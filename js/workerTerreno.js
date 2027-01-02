import { criarAmostradorEstilo } from './estilos.js';
import { calcularPesosRegioes, calcularBboxPoligono, distanciaAssinadaPoligono } from './regioes.js';
import { erosaoHidraulica, erosaoTermica } from './filters.js';

const cacheRegioes = new Map();
let cachePesos = {};
let ultimaChavePesos = '';

function serializarArea(area) {
    if (!Array.isArray(area)) return '';
    let s = '';
    for (let i = 0; i < area.length; i++) {
        s += `${Math.round(area[i][0])},${Math.round(area[i][1])};`;
    }
    return s;
}

function chavePesosDe(tamanho, sementeEstilo, regioes) {
    let s = `${tamanho}|${sementeEstilo}|`;
    for (let i = 0; i < regioes.length; i++) {
        const r = regioes[i];
        s += `${r.codigo}:${r.transicao}:${serializarArea(r.area)}#`;
    }
    return s;
}

function chaveRegiaoDe(estilo, sementeEstilo, tamanho, regiao, nivelMar) {
    const marKey = regiao.costeira ? nivelMar : 0;
    return [
        estilo,
        sementeEstilo,
        tamanho,
        regiao.relevo,
        regiao.rochas,
        regiao.largura,
        regiao.aspereza,
        regiao.semente,
        regiao.costeira ? 1 : 0,
        regiao.bordaMar || 'praia',
        regiao.direcaoCosta || 'sul',
        regiao.transicao,
        marKey,
        serializarArea(regiao.area),
    ].join('|');
}

/**
 * Gera a grade local (em metros) de uma única região + erosão natural (água e encosta)
 * sem normalização pelo min/max, garantindo que mudar outra região nunca altere esta.
 */
function gerarCampoRegiao(estilo, sementeEstilo, regiao, tamanho, minAltura, maxAltura, nivelMar) {
    const trans = Math.max(5, Math.min(300, regiao.transicao || 80));
    const margem = trans + 28;
    const bbox = calcularBboxPoligono(regiao.area, margem, tamanho);
    const w = bbox.x1 - bbox.x0 + 1;
    const h = bbox.z1 - bbox.z0 + 1;
    const total = w * h;

    const amostrar = criarAmostradorEstilo(estilo, sementeEstilo, regiao, tamanho, nivelMar);
    const alturas = new Float32Array(total);
    const rocha = new Float32Array(total);

    for (let lz = 0; lz < h; lz++) {
        const wz = bbox.z0 + lz;
        const lin = lz * w;
        for (let lx = 0; lx < w; lx++) {
            const res = amostrar(bbox.x0 + lx, wz);
            alturas[lin + lx] = res.altura;
            rocha[lin + lx] = res.rocha;
        }
    }

    // Erosão natural na BASE usando filters.js em escala fixa [minAltura..maxAltura]
    const faixa = maxAltura - minAltura || 400;
    const invFaixa = 1 / faixa;
    const norm = new Float32Array(total);
    for (let i = 0; i < total; i++) {
        const n = (alturas[i] - minAltura) * invFaixa;
        norm[i] = n < 0 ? 0 : (n > 1 ? 1 : n);
    }

    const sedimento = new Float32Array(total);
    const fRelevo = Math.max(0, Math.min(2, (regiao.relevo ?? 10) / 10));
    const fRochas = Math.max(0, Math.min(2, (regiao.rochas ?? 10) / 10));

    // Água escorre e cava vales, acumulando terra fina nas baixadas
    const fatorGotas = regiao.costeira ? 0.35 : (0.55 + fRelevo * 0.45);
    const numGotas = Math.round(Math.min(13000, Math.max(900, (total / 16) * fatorGotas)));
    erosaoHidraulica(norm, w, h, {
        numDroplets: numGotas,
        maxLife: 58,
        inertia: 0.14,
        sedimentCap: 6.5,
        erosionRate: regiao.costeira ? 0.045 : 0.085,
        depositRate: 0.14,
        evapRate: 0.022,
        radius: 2,
        seed: ((sementeEstilo | 0) ^ ((regiao.semente | 0) * 2654435761)) >>> 0,
        sedimento,
    });

    // Encostas íngremes derrubam talude pro pé do morro
    const passosTerm = regiao.costeira ? 2 : Math.round(3 + fRelevo * 3 + fRochas * 1.5);
    erosaoTermica(norm, w, h, {
        iterations: passosTerm,
        talus: 0.0032,
        transferRate: 0.28,
        radius: 1,
        strength: 0.6,
        sedimento,
    });

    for (let i = 0; i < total; i++) {
        alturas[i] = minAltura + norm[i] * faixa;
        if (sedimento[i] > 1) sedimento[i] = 1;
    }

    return {
        x0: bbox.x0,
        z0: bbox.z0,
        x1: bbox.x1,
        z1: bbox.z1,
        w,
        h,
        alturas,
        sedimento,
        rocha,
    };
}

/** Compõe um recorte [x0..x1, z0..z1] misturando os campos em cache pelos pesos das regiões. */
function comporArea(regioes, tamanho, x0, z0, x1, z1) {
    const rw = x1 - x0 + 1;
    const rh = z1 - z0 + 1;
    const total = rw * rh;

    const baseOut = new Float32Array(total);
    const sedOut = new Float32Array(total);
    const rochaOut = new Uint8Array(total);

    const entradas = [];
    for (let i = 0; i < regioes.length; i++) {
        const reg = regioes[i];
        const pesoArr = cachePesos[reg.codigo];
        const campo = cacheRegioes.get(reg.codigo);
        if (!pesoArr || !campo) continue;
        // Só inclui regiões que cruzam o recorte
        if (campo.x1 < x0 || campo.x0 > x1 || campo.z1 < z0 || campo.z0 > z1) continue;
        entradas.push({ pesoArr, campo });
    }

    if (entradas.length === 0) {
        return { baseOut, sedOut, rochaOut };
    }

    for (let z = z0; z <= z1; z++) {
        const linMapa = z * tamanho;
        const linOut = (z - z0) * rw;
        for (let x = x0; x <= x1; x++) {
            const idxMapa = linMapa + x;
            const idxOut = linOut + (x - x0);

            let somaH = 0;
            let somaSed = 0;
            let somaRoc = 0;

            for (let k = 0; k < entradas.length; k++) {
                const e = entradas[k];
                const wByte = e.pesoArr[idxMapa];
                if (wByte === 0) continue;

                const c = e.campo;
                if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;

                const w = wByte / 255;
                const ci = (z - c.z0) * c.w + (x - c.x0);
                somaH += c.alturas[ci] * w;
                somaSed += c.sedimento[ci] * w;
                somaRoc += c.rocha[ci] * w;
            }

            baseOut[idxOut] = somaH;
            sedOut[idxOut] = somaSed > 1 ? 1 : somaSed;
            rochaOut[idxOut] = Math.min(255, Math.round(Math.min(1, somaRoc) * 255));
        }
    }

    return { baseOut, sedOut, rochaOut };
}

function processarGerarRegioes(msg) {
    const { id, tamanho, minAltura, maxAltura, estilo, sementeEstilo, mar, regioes, codigoAlvo } = msg;
    const nivelMar = mar ? mar.nivel : 0;

    if (!regioes || regioes.length === 0) {
        cacheRegioes.clear();
        cachePesos = {};
        ultimaChavePesos = '';
        const total = tamanho * tamanho;
        const base = new Float32Array(total);
        const sedimento = new Float32Array(total);
        const rochaMapa = new Uint8Array(total);
        self.postMessage(
            { id, ok: true, tipo: 'total', base, sedimento, rochaMapa, pesosRegioes: {} },
            [base.buffer, sedimento.buffer, rochaMapa.buffer]
        );
        return;
    }

    const chavePesos = chavePesosDe(tamanho, sementeEstilo, regioes);
    const pesosMudaram = chavePesos !== ultimaChavePesos;
    if (pesosMudaram) {
        cachePesos = calcularPesosRegioes(regioes, tamanho, sementeEstilo);
        ultimaChavePesos = chavePesos;
    }

    // Limpa regiões apagadas do cache
    const codigosAtivos = new Set(regioes.map((r) => r.codigo));
    for (const k of cacheRegioes.keys()) {
        if (!codigosAtivos.has(k)) cacheRegioes.delete(k);
    }

    // Gera somente regiões novas ou com controles alterados
    for (let i = 0; i < regioes.length; i++) {
        const reg = regioes[i];
        const chaveR = chaveRegiaoDe(estilo, sementeEstilo, tamanho, reg, nivelMar);
        const existente = cacheRegioes.get(reg.codigo);
        if (!existente || existente.chave !== chaveR) {
            const campo = gerarCampoRegiao(estilo, sementeEstilo, reg, tamanho, minAltura, maxAltura, nivelMar);
            campo.chave = chaveR;
            cacheRegioes.set(reg.codigo, campo);
        }
    }

    // Se mudou apenas controles de uma única região, recompõe só ela + borda de transição
    if (codigoAlvo && !pesosMudaram && cacheRegioes.has(codigoAlvo)) {
        const c = cacheRegioes.get(codigoAlvo);
        const { baseOut, sedOut, rochaOut } = comporArea(regioes, tamanho, c.x0, c.z0, c.x1, c.z1);
        self.postMessage(
            {
                id,
                ok: true,
                tipo: 'parcial',
                area: { x0: c.x0, z0: c.z0, x1: c.x1, z1: c.z1 },
                baseRecorte: baseOut,
                sedimentoRecorte: sedOut,
                rochaRecorte: rochaOut,
            },
            [baseOut.buffer, sedOut.buffer, rochaOut.buffer]
        );
        return;
    }

    // Composição completa do mapa
    const { baseOut, sedOut, rochaOut } = comporArea(regioes, tamanho, 0, 0, tamanho - 1, tamanho - 1);
    const pesosCopia = {};
    const transfer = [baseOut.buffer, sedOut.buffer, rochaOut.buffer];
    for (const codigo of Object.keys(cachePesos)) {
        const clone = new Uint8Array(cachePesos[codigo]);
        pesosCopia[codigo] = clone;
        transfer.push(clone.buffer);
    }

    self.postMessage(
        {
            id,
            ok: true,
            tipo: 'total',
            base: baseOut,
            sedimento: sedOut,
            rochaMapa: rochaOut,
            pesosRegioes: pesosCopia,
        },
        transfer
    );
}

function processarEstiloGlobal(msg) {
    const { id, tamanho, minAltura, maxAltura, estilo, sementeEstilo, mar } = msg;
    const nivelMar = mar ? mar.nivel : 0;
    const regVirtual = {
        codigo: '__global',
        area: [[0, 0], [tamanho - 1, 0], [tamanho - 1, tamanho - 1], [0, tamanho - 1]],
        relevo: 10,
        rochas: 10,
        largura: 10,
        aspereza: 10,
        transicao: 5,
        semente: 1,
        costeira: false,
    };
    const campo = gerarCampoRegiao(estilo, sementeEstilo, regVirtual, tamanho, minAltura, maxAltura, nivelMar);
    const rochaMapa = new Uint8Array(campo.rocha.length);
    for (let i = 0; i < rochaMapa.length; i++) {
        rochaMapa[i] = Math.min(255, Math.round(Math.min(1, campo.rocha[i]) * 255));
    }

    self.postMessage(
        {
            id,
            ok: true,
            tipo: 'total',
            base: campo.alturas,
            sedimento: campo.sedimento,
            rochaMapa,
            pesosRegioes: {},
        },
        [campo.alturas.buffer, campo.sedimento.buffer, rochaMapa.buffer]
    );
}

function processarErosaoEscultura(msg) {
    const { id, tamanho, minAltura, maxAltura, final, modo, forca, area, semente } = msg;
    const total = tamanho * tamanho;
    const faixa = maxAltura - minAltura || 400;
    const invFaixa = 1 / faixa;

    const norm = new Float32Array(total);
    for (let i = 0; i < total; i++) {
        const n = (final[i] - minAltura) * invFaixa;
        norm[i] = n < 0 ? 0 : (n > 1 ? 1 : n);
    }

    const sedimentoExtra = new Float32Array(total);
    if (modo === 'agua') {
        const gotas = Math.round(Math.min(35000, Math.max(4000, (total / 14) * (0.4 + forca * 1.2))));
        erosaoHidraulica(norm, tamanho, tamanho, {
            numDroplets: gotas,
            maxLife: 72,
            inertia: 0.12,
            sedimentCap: 8,
            erosionRate: 0.14 * forca,
            depositRate: 0.14,
            evapRate: 0.02,
            radius: 2,
            seed: semente || 42,
            sedimento: sedimentoExtra,
        });
    } else {
        erosaoTermica(norm, tamanho, tamanho, {
            iterations: Math.max(2, Math.round(14 * forca)),
            talus: 0.0028,
            transferRate: 0.34,
            radius: 1,
            strength: Math.max(0.2, forca),
            sedimento: sedimentoExtra,
        });
    }

    const delta = new Float32Array(total);
    const temArea = Array.isArray(area) && area.length >= 3;
    const bbox = temArea
        ? calcularBboxPoligono(area, 24, tamanho)
        : { x0: 0, z0: 0, x1: tamanho - 1, z1: tamanho - 1 };

    for (let z = bbox.z0; z <= bbox.z1; z++) {
        const lin = z * tamanho;
        for (let x = bbox.x0; x <= bbox.x1; x++) {
            const i = lin + x;
            let peso = 1;
            if (temArea) {
                const sd = distanciaAssinadaPoligono(x, z, area);
                let t = (sd + 12) / 24;
                if (t <= 0) continue;
                if (t > 1) t = 1;
                peso = t * t * (3 - 2 * t);
            }
            const novoMetros = minAltura + norm[i] * faixa;
            delta[i] = (novoMetros - final[i]) * peso;
            sedimentoExtra[i] *= peso;
        }
    }

    self.postMessage(
        { id, ok: true, tipo: 'erosao_delta', delta, sedimentoExtra, area: bbox },
        [delta.buffer, sedimentoExtra.buffer]
    );
}

self.onmessage = (ev) => {
    const msg = ev.data;
    try {
        if (msg.tipo === 'gerar_regioes') {
            processarGerarRegioes(msg);
        } else if (msg.tipo === 'estilo_global') {
            processarEstiloGlobal(msg);
        } else if (msg.tipo === 'erosao_escultura') {
            processarErosaoEscultura(msg);
        } else if (msg.tipo === 'limpar_cache') {
            cacheRegioes.clear();
            cachePesos = {};
            ultimaChavePesos = '';
            self.postMessage({ id: msg.id, ok: true, tipo: 'cache_limpo' });
        }
    } catch (erro) {
        self.postMessage({ id: msg.id, ok: false, erro: erro?.message || String(erro) });
    }
};
