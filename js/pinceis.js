import { computeFalloff, calcularMediaVizinhos, aplicarNivelarPonto } from './brush.js';
import { criarRuido2D, amostrarRuidoFbm } from './noise.js';
import { alturaEm } from './mapa.js';

let ruidoCacheSemente = null;
let ruidoCacheFn = null;

function obterRuidoOndular(semente) {
    if (ruidoCacheSemente !== semente || !ruidoCacheFn) {
        ruidoCacheSemente = semente;
        ruidoCacheFn = criarRuido2D(semente);
    }
    return ruidoCacheFn;
}

function limitarAltura(mapa, valor) {
    if (valor < mapa.minAltura) return mapa.minAltura;
    if (valor > mapa.maxAltura) return mapa.maxAltura;
    return valor;
}

/** Grava a altura final desejada convertendo a diferença para a camada ESCULTURA. */
function gravarAlturaFinal(mapa, idx, novoFinal) {
    const clamped = limitarAltura(mapa, novoFinal);
    mapa.escultura[idx] = clamped - mapa.base[idx];
    mapa.final[idx] = clamped;
}

/** Distância ao quadrado de um ponto (px, pz) até um segmento AB. */
function distSegmentoSq(px, pz, ax, az, bx, bz) {
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-6) {
        const dx = px - ax;
        const dz = pz - az;
        return dx * dx + dz * dz;
    }
    let t = ((px - ax) * abx + (pz - az) * abz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const cx = ax + abx * t;
    const cz = az + abz * t;
    const dx = px - cx;
    const dz = pz - cz;
    return dx * dx + dz * dz;
}

/** Calcula o retângulo afetado na grade para a lista de pontos e raio. */
function calcularBbox(pontos, raio, tamanho) {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < pontos.length; i++) {
        const px = pontos[i][0];
        const pz = pontos[i][1];
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
    }

    const lim = tamanho - 1;
    return {
        x0: Math.max(0, Math.floor(minX - raio)),
        z0: Math.max(0, Math.floor(minZ - raio)),
        x1: Math.min(lim, Math.ceil(maxX + raio)),
        z1: Math.min(lim, Math.ceil(maxZ + raio)),
    };
}

/**
 * Calcula o peso [0..1] em cada ponto da área afetada usando o falloff de brush.js.
 * Usar o máximo ao longo dos segmentos evita caroços em pontos sobrepostos.
 */
function calcularPesos(pontos, raio, borda, area) {
    const w = area.x1 - area.x0 + 1;
    const h = area.z1 - area.z0 + 1;
    const pesos = new Float32Array(w * h);
    const raioSq = raio * raio;
    const raioNucleo = raio * (1 - borda);
    const faixaBorda = raio - raioNucleo;

    const numSegs = Math.max(1, pontos.length - 1);
    for (let s = 0; s < numSegs; s++) {
        const a = pontos[s];
        const b = pontos[Math.min(s + 1, pontos.length - 1)];

        const sx0 = Math.max(area.x0, Math.floor(Math.min(a[0], b[0]) - raio));
        const sz0 = Math.max(area.z0, Math.floor(Math.min(a[1], b[1]) - raio));
        const sx1 = Math.min(area.x1, Math.ceil(Math.max(a[0], b[0]) + raio));
        const sz1 = Math.min(area.z1, Math.ceil(Math.max(a[1], b[1]) + raio));

        for (let z = sz0; z <= sz1; z++) {
            const linLocal = (z - area.z0) * w;
            for (let x = sx0; x <= sx1; x++) {
                const dSq = distSegmentoSq(x, z, a[0], a[1], b[0], b[1]);
                if (dSq > raioSq) continue;
                const peso = computeFalloff(Math.sqrt(dSq), raioNucleo, faixaBorda, raio);
                const li = linLocal + (x - area.x0);
                if (peso > pesos[li]) pesos[li] = peso;
            }
        }
    }

    return pesos;
}

function aplicarSubirDescer(mapa, area, pesos, sinal, forca) {
    const tam = mapa.tamanho;
    const w = area.x1 - area.x0 + 1;

    for (let z = area.z0; z <= area.z1; z++) {
        const linMapa = z * tam;
        const linLocal = (z - area.z0) * w;
        for (let x = area.x0; x <= area.x1; x++) {
            const peso = pesos[linLocal + (x - area.x0)];
            if (peso <= 0) continue;
            const idx = linMapa + x;
            gravarAlturaFinal(mapa, idx, mapa.final[idx] + sinal * forca * peso);
        }
    }
}

/** Alisar: usa o núcleo 3x3 ponderado de brush.js sobre a altura final. */
function aplicarAlisar(mapa, area, pesos, forca) {
    const tam = mapa.tamanho;
    const w = area.x1 - area.x0 + 1;
    const h = area.z1 - area.z0 + 1;
    const borrado = new Float32Array(w * h);
    const passos = forca >= 0.45 ? 2 : 1;
    const misturaPasso = Math.min(1, forca / passos * 1.15);

    for (let p = 0; p < passos; p++) {
        for (let z = area.z0; z <= area.z1; z++) {
            const linLocal = (z - area.z0) * w;
            for (let x = area.x0; x <= area.x1; x++) {
                const li = linLocal + (x - area.x0);
                if (pesos[li] <= 0) continue;
                borrado[li] = calcularMediaVizinhos(mapa.final, tam, x, z);
            }
        }

        for (let z = area.z0; z <= area.z1; z++) {
            const linMapa = z * tam;
            const linLocal = (z - area.z0) * w;
            for (let x = area.x0; x <= area.x1; x++) {
                const li = linLocal + (x - area.x0);
                const peso = pesos[li];
                if (peso <= 0) continue;
                const idx = linMapa + x;
                const atual = mapa.final[idx];
                const novo = atual + (borrado[li] - atual) * (misturaPasso * peso);
                gravarAlturaFinal(mapa, idx, novo);
            }
        }
    }
}

/** Nivelar: usa a fórmula de brush.js sobre a altura final. */
function aplicarNivelar(mapa, area, pesos, pontos, forca, alturaAlvoOpt) {
    const tam = mapa.tamanho;
    const w = area.x1 - area.x0 + 1;
    const alvo = typeof alturaAlvoOpt === 'number' && Number.isFinite(alturaAlvoOpt)
        ? alturaAlvoOpt
        : alturaEm(mapa, pontos[0][0], pontos[0][1]);

    for (let z = area.z0; z <= area.z1; z++) {
        const linMapa = z * tam;
        const linLocal = (z - area.z0) * w;
        for (let x = area.x0; x <= area.x1; x++) {
            const peso = pesos[linLocal + (x - area.x0)];
            if (peso <= 0) continue;
            const idx = linMapa + x;
            const novo = aplicarNivelarPonto(mapa.final[idx], alvo, forca * peso);
            gravarAlturaFinal(mapa, idx, novo);
        }
    }
}

/**
 * Penhasco: aplica curva em S monotônica em torno da altura média da encosta.
 * Deixa a parede quase vertical sem ultrapassar os limites locais e sem furar o terreno.
 */
function aplicarPenhasco(mapa, area, pesos, pontos, forca) {
    const tam = mapa.tamanho;
    const w = area.x1 - area.x0 + 1;

    let hMin = Infinity;
    let hMax = -Infinity;

    for (let z = area.z0; z <= area.z1; z++) {
        const linMapa = z * tam;
        const linLocal = (z - area.z0) * w;
        for (let x = area.x0; x <= area.x1; x++) {
            if (pesos[linLocal + (x - area.x0)] <= 0.04) continue;
            const h = mapa.final[linMapa + x];
            if (h < hMin) hMin = h;
            if (h > hMax) hMax = h;
        }
    }

    const faixa = hMax - hMin;
    if (faixa < 0.25) return false;

    let somaCentro = 0;
    for (let i = 0; i < pontos.length; i++) {
        somaCentro += alturaEm(mapa, pontos[i][0], pontos[i][1]);
    }
    const hCentroBruto = somaCentro / pontos.length;
    const hCentro = Math.max(hMin + faixa * 0.15, Math.min(hMax - faixa * 0.15, hCentroBruto));
    const faixaCima = Math.max(0.01, hMax - hCentro);
    const faixaBaixo = Math.max(0.01, hCentro - hMin);

    for (let z = area.z0; z <= area.z1; z++) {
        const linMapa = z * tam;
        const linLocal = (z - area.z0) * w;
        for (let x = area.x0; x <= area.x1; x++) {
            const peso = pesos[linLocal + (x - area.x0)];
            if (peso <= 0) continue;
            const idx = linMapa + x;
            const h = mapa.final[idx];

            let hAlvo;
            if (h >= hCentro) {
                const u = Math.min(1, (h - hCentro) / faixaCima);
                hAlvo = hCentro + Math.pow(u, 0.34) * faixaCima;
            } else {
                const u = Math.min(1, (hCentro - h) / faixaBaixo);
                hAlvo = hCentro - Math.pow(u, 0.34) * faixaBaixo;
            }

            const novo = h + (hAlvo - h) * (forca * peso);
            gravarAlturaFinal(mapa, idx, novo);
        }
    }

    return true;
}

/** Ondular: cria ondulação natural usando o ruído Simplex de noise.js. */
function aplicarOndular(mapa, area, pesos, raio, forca, inverso) {
    const tam = mapa.tamanho;
    const w = area.x1 - area.x0 + 1;
    const noise2D = obterRuidoOndular((mapa.semente || 1) + 1337);
    const escala = Math.max(8, raio * 0.68);
    const sinal = inverso ? -1 : 1;

    for (let z = area.z0; z <= area.z1; z++) {
        const linMapa = z * tam;
        const linLocal = (z - area.z0) * w;
        for (let x = area.x0; x <= area.x1; x++) {
            const peso = pesos[linLocal + (x - area.x0)];
            if (peso <= 0) continue;
            const idx = linMapa + x;
            const onda = amostrarRuidoFbm(noise2D, x, z, escala, 3, 0.5, 2.0);
            gravarAlturaFinal(mapa, idx, mapa.final[idx] + sinal * onda * forca * peso);
        }
    }
}

/**
 * Executa um comando validado do tipo "pincel".
 * Retorna a área afetada { x0, z0, x1, z1 } ou null se nada mudou.
 */
export function aplicarComandoPincel(mapa, cmd, aoAntesDeAlterar) {
    const area = calcularBbox(cmd.pontos, cmd.raio, mapa.tamanho);
    if (area.x0 > area.x1 || area.z0 > area.z1) return null;

    if (aoAntesDeAlterar) {
        aoAntesDeAlterar(mapa, area.x0, area.z0, area.x1, area.z1);
    }

    const pesos = calcularPesos(cmd.pontos, cmd.raio, cmd.borda, area);

    switch (cmd.modo) {
        case 'subir':
            aplicarSubirDescer(mapa, area, pesos, 1, cmd.forca);
            return area;
        case 'descer':
            aplicarSubirDescer(mapa, area, pesos, -1, cmd.forca);
            return area;
        case 'alisar':
            aplicarAlisar(mapa, area, pesos, cmd.forca);
            return area;
        case 'nivelar':
            aplicarNivelar(mapa, area, pesos, cmd.pontos, cmd.forca, cmd.alturaAlvo);
            return area;
        case 'penhasco':
            return aplicarPenhasco(mapa, area, pesos, cmd.pontos, cmd.forca) ? area : null;
        case 'ondular':
            aplicarOndular(mapa, area, pesos, cmd.raio, cmd.forca, Boolean(cmd.inverso));
            return area;
        default:
            return null;
    }
}
