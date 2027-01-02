import { criarRuido2D } from './noise.js';
import {
    ESTILOS,
    MODELOS_PADRAO,
    CORES_LISTA_REGIAO,
    criarAmostradorEstilo,
} from './estilos.js';

const CHAVE_MODELOS = 'forja_modelos_usuario_v1';

/** Distância ao quadrado de ponto (px, pz) até segmento AB. */
function distSegSq(px, pz, ax, az, bx, bz) {
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-6) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
    let t = ((px - ax) * abx + (pz - az) * abz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const cx = ax + abx * t;
    const cz = az + abz * t;
    const dx = px - cx;
    const dz = pz - cz;
    return dx * dx + dz * dz;
}

/**
 * Distância assinada de um ponto (px, pz) até um polígono fechado.
 * Positivo = dentro; negativo = fora.
 */
export function distanciaAssinadaPoligono(px, pz, area) {
    const n = area.length;
    if (n < 3) return -9999;

    let dentro = false;
    let minDistSq = Infinity;

    for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = area[j][0], az = area[j][1];
        const bx = area[i][0], bz = area[i][1];

        const cruza = ((az > pz) !== (bz > pz))
            && (px < ((bx - ax) * (pz - az)) / ((bz - az) || 1e-9) + ax);
        if (cruza) dentro = !dentro;

        const dSq = distSegSq(px, pz, ax, az, bx, bz);
        if (dSq < minDistSq) minDistSq = dSq;
    }

    const d = Math.sqrt(minDistSq);
    return dentro ? d : -d;
}

/** Caixa envolvente de um polígono com margem em metros. */
export function calcularBboxPoligono(area, margem, tamanho) {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < area.length; i++) {
        const x = area[i][0];
        const z = area[i][1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
    }
    const lim = tamanho - 1;
    return {
        x0: Math.max(0, Math.floor(minX - margem)),
        z0: Math.max(0, Math.floor(minZ - margem)),
        x1: Math.min(lim, Math.ceil(maxX + margem)),
        z1: Math.min(lim, Math.ceil(maxZ + margem)),
    };
}

/**
 * Calcula os pesos [0..255] de cada região em cada ponto do mapa,
 * com borda irregular orgânica e transição suave sem degraus nem linhas retas.
 * Usa grade auxiliar com passo de 4 m interpolada bilinearmente (rápido e suave).
 */
export function calcularPesosRegioes(regioes, tamanho, sementeEstilo = 70046) {
    const total = tamanho * tamanho;
    const resultado = {};
    if (!regioes || regioes.length === 0) return resultado;

    const passo = tamanho >= 1024 ? 8 : 4;
    const gw = Math.ceil((tamanho - 1) / passo) + 1;
    const rBorda = criarRuido2D((sementeEstilo | 0) + 919);

    // Ruído de borda compartilhado: garante que divisas vizinhas somem 1 sem fenda
    const warpGrid = new Float32Array(gw * gw);
    for (let gz = 0; gz < gw; gz++) {
        const wz = Math.min(tamanho - 1, gz * passo);
        for (let gx = 0; gx < gw; gx++) {
            const wx = Math.min(tamanho - 1, gx * passo);
            warpGrid[gz * gw + gx] = rBorda(wx / 46, wz / 46) * 0.72 + rBorda(wx / 19, wz / 19) * 0.28;
        }
    }

    const pesosBrutos = new Array(regioes.length);
    const somaTotal = new Float32Array(total);

    for (let r = 0; r < regioes.length; r++) {
        const reg = regioes[r];
        const trans = Math.max(5, Math.min(300, reg.transicao || 80));
        const metade = trans * 0.5;
        const ampWarp = Math.min(trans * 0.34, 24);
        const bbox = calcularBboxPoligono(reg.area, trans + ampWarp + passo * 2, tamanho);

        // Avalia distância assinada só dentro da bbox na grade reduzida
        const gx0 = Math.max(0, Math.floor(bbox.x0 / passo));
        const gz0 = Math.max(0, Math.floor(bbox.z0 / passo));
        const gx1 = Math.min(gw - 1, Math.ceil(bbox.x1 / passo));
        const gz1 = Math.min(gw - 1, Math.ceil(bbox.z1 / passo));
        const subW = gx1 - gx0 + 1;
        const subH = gz1 - gz0 + 1;
        const subPeso = new Float32Array(subW * subH);

        for (let gz = gz0; gz <= gz1; gz++) {
            const wz = Math.min(tamanho - 1, gz * passo);
            const linSub = (gz - gz0) * subW;
            const linWarp = gz * gw;
            for (let gx = gx0; gx <= gx1; gx++) {
                const wx = Math.min(tamanho - 1, gx * passo);
                const sd = distanciaAssinadaPoligono(wx, wz, reg.area);
                const sdOrg = sd + warpGrid[linWarp + gx] * ampWarp;
                let t = (sdOrg + metade) / trans;
                if (t <= 0) t = 0;
                else if (t >= 1) t = 1;
                else t = t * t * (3 - 2 * t);
                subPeso[linSub + (gx - gx0)] = t;
            }
        }

        // Interpola bilinearmente para a grade completa só na bbox
        const arr = new Float32Array(total);
        for (let z = bbox.z0; z <= bbox.z1; z++) {
            const fz = z / passo;
            const iz0 = Math.min(gz1, Math.max(gz0, Math.floor(fz)));
            const iz1 = Math.min(gz1, iz0 + 1);
            const tz = fz - iz0;
            const linM = z * tamanho;
            const s0 = (iz0 - gz0) * subW;
            const s1 = (iz1 - gz0) * subW;

            for (let x = bbox.x0; x <= bbox.x1; x++) {
                const fx = x / passo;
                const ix0 = Math.min(gx1, Math.max(gx0, Math.floor(fx)));
                const ix1 = Math.min(gx1, ix0 + 1);
                const tx = fx - ix0;

                const w00 = subPeso[s0 + (ix0 - gx0)];
                const w10 = subPeso[s0 + (ix1 - gx0)];
                const w01 = subPeso[s1 + (ix0 - gx0)];
                const w11 = subPeso[s1 + (ix1 - gx0)];
                const w = (w00 * (1 - tx) + w10 * tx) * (1 - tz)
                    + (w01 * (1 - tx) + w11 * tx) * tz;

                if (w > 0.0005) {
                    const idx = linM + x;
                    arr[idx] = w;
                    somaTotal[idx] += w;
                }
            }
        }

        pesosBrutos[r] = arr;
    }

    // Normaliza quando soma > 1 (e compacta em Uint8Array 0..255)
    for (let r = 0; r < regioes.length; r++) {
        const arr = pesosBrutos[r];
        const out = new Uint8Array(total);
        for (let i = 0; i < total; i++) {
            const w = arr[i];
            if (w <= 0) continue;
            const s = somaTotal[i];
            const norm = s > 1 ? w / s : w;
            out[i] = Math.min(255, Math.round(norm * 255));
        }
        resultado[regioes[r].codigo] = out;
    }

    return resultado;
}

/**
 * Divide o mapa em N regiões em sequência com divisas tortas e naturais.
 * ladoInicio: 'norte' | 'sul' | 'oeste' | 'leste'
 */
export function gerarDivisaoMapa(tamanho, quantidade, ladoInicio = 'norte', semente = 123, modelosIds = []) {
    const n = Math.max(2, Math.min(6, quantidade | 0));
    const max = tamanho - 1;
    const vertical = ladoInicio === 'norte' || ladoInicio === 'sul';
    const invertido = ladoInicio === 'sul' || ladoInicio === 'leste';
    const rDiv = criarRuido2D((semente | 0) + 777);
    const segmentos = 16;

    // Gera (n - 1) linhas divisórias onduladas
    const linhas = [];
    for (let k = 1; k < n; k++) {
        const frac = k / n;
        const basePos = invertido ? (1 - frac) * max : frac * max;
        const amp = Math.min(max * 0.09, (max / n) * 0.34);
        const pts = [];
        for (let s = 0; s <= segmentos; s++) {
            const t = s / segmentos;
            const eixo = t * max;
            const onda = rDiv(t * 2.3 + k * 5.1, k * 1.7) * amp;
            const pos = Math.max(12, Math.min(max - 12, basePos + onda));
            pts.push(vertical ? [Math.round(eixo), Math.round(pos)] : [Math.round(pos), Math.round(eixo)]);
        }
        linhas.push(pts);
    }

    const bordaIni = [];
    const bordaFim = [];
    for (let s = 0; s <= segmentos; s++) {
        const eixo = Math.round((s / segmentos) * max);
        if (vertical) {
            bordaIni.push([eixo, invertido ? max : 0]);
            bordaFim.push([eixo, invertido ? 0 : max]);
        } else {
            bordaIni.push([invertido ? max : 0, eixo]);
            bordaFim.push([invertido ? 0 : max, eixo]);
        }
    }

    const dirOposta = { norte: 'sul', sul: 'norte', oeste: 'leste', leste: 'oeste' }[ladoInicio] || 'sul';
    const modelos = [...MODELOS_PADRAO, ...carregarModelosUsuario()];
    const comandos = [];

    for (let i = 0; i < n; i++) {
        const lA = i === 0 ? bordaIni : linhas[i - 1];
        const lB = i === n - 1 ? bordaFim : linhas[i];
        const area = [...lA, ...[...lB].reverse()];

        const idMod = modelosIds[i] || MODELOS_PADRAO[i % MODELOS_PADRAO.length].id;
        const mod = modelos.find((m) => m.id === idMod) || MODELOS_PADRAO[0];
        const direcaoCosta = i === 0 ? ladoInicio : dirOposta;

        comandos.push({
            op: 'regiao',
            codigo: `R${i + 1}`,
            nome: mod.nome,
            area,
            relevo: mod.relevo,
            rochas: mod.rochas,
            largura: mod.largura ?? 10,
            aspereza: mod.aspereza ?? 10,
            transicao: mod.transicao ?? 80,
            semente: ((semente | 0) + (i + 1) * 137) % 99999,
            costeira: Boolean(mod.costeira),
            bordaMar: mod.bordaMar || 'praia',
            direcaoCosta,
            cor: CORES_LISTA_REGIAO[i % CORES_LISTA_REGIAO.length],
            tomCor: mod.tomCor || '#8b9376',
            tomForca: mod.tomForca || 0,
        });
    }

    return comandos;
}

/** Cria um polígono retangular centrado em (cx, cz) com largura e comprimento em metros. */
export function criarAreaRetangulo(cx, cz, largura, comprimento, tamanho) {
    const max = tamanho - 1;
    const x0 = Math.max(0, Math.min(max, Math.round(cx - largura * 0.5)));
    const x1 = Math.max(0, Math.min(max, Math.round(cx + largura * 0.5)));
    const z0 = Math.max(0, Math.min(max, Math.round(cz - comprimento * 0.5)));
    const z1 = Math.max(0, Math.min(max, Math.round(cz + comprimento * 0.5)));
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
}

/** Renderiza uma miniatura sombreada rápida (para o botão "Outras opções"). */
export function renderizarMiniaturaRegiao(canvas, nomeEstilo, sementeEstilo, regiao, tamanhoMapa, nivelMar = 0) {
    const w = canvas.width;
    const h = canvas.height;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const data = img.data;

    const bbox = calcularBboxPoligono(regiao.area, 0, tamanhoMapa);
    const spanX = Math.max(32, bbox.x1 - bbox.x0);
    const spanZ = Math.max(32, bbox.z1 - bbox.z0);
    const amostrar = criarAmostradorEstilo(nomeEstilo, sementeEstilo, regiao, tamanhoMapa, nivelMar);
    const est = ESTILOS[nomeEstilo] || ESTILOS.estepe_fria;

    const grid = new Float32Array(w * h);
    const rochaG = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        const wz = bbox.z0 + (y / Math.max(1, h - 1)) * spanZ;
        for (let x = 0; x < w; x++) {
            const wx = bbox.x0 + (x / Math.max(1, w - 1)) * spanX;
            const res = amostrar(wx, wz);
            grid[y * w + x] = res.altura;
            rochaG[y * w + x] = res.rocha;
        }
    }

    const passoX = spanX / w;
    const passoZ = spanZ / h;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            const alt = grid[i];
            const hx = grid[y * w + Math.min(w - 1, x + 1)] - grid[y * w + Math.max(0, x - 1)];
            const hz = grid[Math.min(h - 1, y + 1) * w + x] - grid[Math.max(0, y - 1) * w + x];
            const sx = hx / (2 * passoX);
            const sz = hz / (2 * passoZ);
            const inv = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
            const luz = Math.max(0.35, Math.min(1.25, (-sx * 0.55 + 0.72 - sz * 0.4) * inv + 0.3));
            const inc = 1 - inv;
            const fRocha = Math.min(1, inc * 2.4 + rochaG[i] * 0.6);

            let r, g, b;
            if (regiao.costeira && alt <= nivelMar) {
                r = 0.16; g = 0.38; b = 0.54;
            } else {
                const cBase = est.cores.chaoA;
                const cRoc = est.cores.rocha;
                r = (cBase[0] + (cRoc[0] - cBase[0]) * fRocha) * luz;
                g = (cBase[1] + (cRoc[1] - cBase[1]) * fRocha) * luz;
                b = (cBase[2] + (cRoc[2] - cBase[2]) * fRocha) * luz;
            }

            const p = i * 4;
            data[p] = Math.min(255, Math.max(0, Math.round(r * 255)));
            data[p + 1] = Math.min(255, Math.max(0, Math.round(g * 255)));
            data[p + 2] = Math.min(255, Math.max(0, Math.round(b * 255)));
            data[p + 3] = 255;
        }
    }
    ctx.putImageData(img, 0, 0);
}

/** Carrega modelos de região salvos pelo usuário no aparelho. */
export function carregarModelosUsuario() {
    try {
        const bruto = localStorage.getItem(CHAVE_MODELOS);
        if (!bruto) return [];
        const lista = JSON.parse(bruto);
        return Array.isArray(lista) ? lista : [];
    } catch (_) {
        return [];
    }
}

/** Salva um modelo personalizado do usuário. */
export function salvarModeloUsuario(modelo) {
    const lista = carregarModelosUsuario().filter((m) => m.id !== modelo.id);
    lista.push(modelo);
    try { localStorage.setItem(CHAVE_MODELOS, JSON.stringify(lista)); } catch (_) {}
    return lista;
}

/** Remove um modelo personalizado do usuário. */
export function removerModeloUsuario(id) {
    const lista = carregarModelosUsuario().filter((m) => m.id !== id);
    try { localStorage.setItem(CHAVE_MODELOS, JSON.stringify(lista)); } catch (_) {}
    return lista;
}
