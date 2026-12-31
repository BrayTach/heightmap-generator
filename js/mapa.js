import { generateHeightMap } from './noise.js';

export const TIPOS_BASE = {
    planicie: { octaves: 3, persistence: 0.35, lacunarity: 2.0, scale: 260, piso: 0, teto: 4 },
    planicie_acidentada: { octaves: 5, persistence: 0.45, lacunarity: 2.3, scale: 170, piso: -2, teto: 18 },
    colinas: { octaves: 5, persistence: 0.42, lacunarity: 2.2, scale: 240, piso: -5, teto: 55 },
    rochedo: { octaves: 7, persistence: 0.52, lacunarity: 2.5, scale: 130, piso: -8, teto: 75 },
    serra: { octaves: 8, persistence: 0.50, lacunarity: 2.4, scale: 220, piso: -10, teto: 210 },
    vale: { octaves: 4, persistence: 0.38, lacunarity: 2.1, scale: 280, piso: -30, teto: 40 },
};

/**
 * Cria o estado do mapa no formato fixo do Forja:
 * origem no canto noroeste (0, 0), x -> leste, z -> sul, índice = z * tamanho + x.
 */
export function criarMapa(tamanho = 512, minAltura = -50, maxAltura = 350) {
    const total = tamanho * tamanho;
    return {
        tamanho,
        minAltura,
        maxAltura,
        tipoBase: 'colinas',
        semente: 70046,
        base: new Float32Array(total),
        escultura: new Float32Array(total),
        final: new Float32Array(total),
        marcadores: [],
    };
}

/** Redimensiona o mapa (512 ou 1024), reiniciando as camadas. */
export function redimensionarMapa(mapa, novoTamanho) {
    const total = novoTamanho * novoTamanho;
    mapa.tamanho = novoTamanho;
    mapa.base = new Float32Array(total);
    mapa.escultura = new Float32Array(total);
    mapa.final = new Float32Array(total);
}

/** Converte metros para [0, 1] (usado pelas funções da base original). */
export function metrosParaNorm(mapa, metros) {
    const faixa = mapa.maxAltura - mapa.minAltura || 1;
    return Math.max(0, Math.min(1, (metros - mapa.minAltura) / faixa));
}

/** Converte [0, 1] para metros na faixa do projeto. */
export function normParaMetros(mapa, norm) {
    return mapa.minAltura + norm * (mapa.maxAltura - mapa.minAltura);
}

/** Recalcula a altura final = BASE + ESCULTURA respeitando os limites. */
export function recalcularFinal(mapa) {
    const { base, escultura, final, minAltura, maxAltura } = mapa;
    for (let i = 0; i < final.length; i++) {
        const h = base[i] + escultura[i];
        final[i] = h < minAltura ? minAltura : (h > maxAltura ? maxAltura : h);
    }
}

/**
 * Gera a camada BASE usando generateHeightMap de noise.js (0..1 -> metros),
 * mantendo a camada ESCULTURA intacta por cima.
 */
export function gerarBase(mapa, tipo = 'colinas', semente = 70046) {
    const receita = TIPOS_BASE[tipo] || TIPOS_BASE.colinas;
    const norm = generateHeightMap({
        seed: semente,
        mapSize: mapa.tamanho,
        octaves: receita.octaves,
        persistence: receita.persistence,
        lacunarity: receita.lacunarity,
        scale: receita.scale * (mapa.tamanho / 512),
        panX: 0,
        panY: 0,
        blackLevel: 0,
        whiteLevel: 1,
    });

    const amplitude = receita.teto - receita.piso;
    for (let i = 0; i < norm.length; i++) {
        mapa.base[i] = receita.piso + norm[i] * amplitude;
    }

    mapa.tipoBase = tipo;
    mapa.semente = semente;
    recalcularFinal(mapa);
}

/** Retorna a altura final em metros em (x, z) com interpolação bilinear. */
export function alturaEm(mapa, x, z) {
    const max = mapa.tamanho - 1;
    const cx = x < 0 ? 0 : (x > max ? max : x);
    const cz = z < 0 ? 0 : (z > max ? max : z);

    const x0 = Math.floor(cx);
    const z0 = Math.floor(cz);
    const x1 = x0 < max ? x0 + 1 : max;
    const z1 = z0 < max ? z0 + 1 : max;
    const fx = cx - x0;
    const fz = cz - z0;

    const tam = mapa.tamanho;
    const f = mapa.final;
    const h00 = f[z0 * tam + x0];
    const h10 = f[z0 * tam + x1];
    const h01 = f[z1 * tam + x0];
    const h11 = f[z1 * tam + x1];

    return h00 * (1 - fx) * (1 - fz)
        + h10 * fx * (1 - fz)
        + h01 * (1 - fx) * fz
        + h11 * fx * fz;
}

/** Interseção de raio com a caixa envolvente do terreno. */
function limitarRaioNaCaixa(origem, dir, maxCoord, minY, maxY) {
    let tMin = 0.5;
    let tMax = 1800;

    const eixos = [
        [origem.x, dir.x, 0, maxCoord],
        [origem.y, dir.y, minY - 5, maxY + 5],
        [origem.z, dir.z, 0, maxCoord],
    ];

    for (const [o, d, lo, hi] of eixos) {
        if (Math.abs(d) < 1e-6) {
            if (o < lo || o > hi) return null;
        } else {
            let t1 = (lo - o) / d;
            let t2 = (hi - o) / d;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            if (t1 > tMin) tMin = t1;
            if (t2 < tMax) tMax = t2;
            if (tMin > tMax) return null;
        }
    }

    return { tMin, tMax };
}

/**
 * Encontra onde um raio (câmera + direção da mira) toca o terreno andando
 * pela grade de alturas com refinamento binário. Rápido o bastante pra 60 fps.
 */
export function acertarTerreno(mapa, origem, direcao) {
    const maxCoord = mapa.tamanho - 1;
    const intervalo = limitarRaioNaCaixa(origem, direcao, maxCoord, mapa.minAltura, mapa.maxAltura);
    if (!intervalo) return null;

    let t = intervalo.tMin;
    let tAnt = t;
    const tFim = intervalo.tMax;

    while (t <= tFim) {
        const px = origem.x + direcao.x * t;
        const py = origem.y + direcao.y * t;
        const pz = origem.z + direcao.z * t;

        if (px >= 0 && px <= maxCoord && pz >= 0 && pz <= maxCoord) {
            const h = alturaEm(mapa, px, pz);
            if (py <= h) {
                let lo = tAnt;
                let hi = t;
                for (let i = 0; i < 8; i++) {
                    const mid = (lo + hi) * 0.5;
                    const mx = origem.x + direcao.x * mid;
                    const my = origem.y + direcao.y * mid;
                    const mz = origem.z + direcao.z * mid;
                    if (my <= alturaEm(mapa, mx, mz)) hi = mid;
                    else lo = mid;
                }
                const rx = origem.x + direcao.x * hi;
                const rz = origem.z + direcao.z * hi;
                return { x: rx, y: alturaEm(mapa, rx, rz), z: rz, distancia: hi };
            }
        }

        tAnt = t;
        const passo = t < 120 ? 1.0 : (t < 380 ? 2.5 : 5.0);
        t += passo;
    }

    return null;
}
