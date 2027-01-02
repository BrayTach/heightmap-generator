import { generateHeightMap } from './noise.js';
import { hexParaRgb01 } from './estilos.js';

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
 * Três camadas de altura: BASE + ESCULTURA + ASSENTAMENTO.
 * Mapa novo começa plano até escolher estilo ou regiões.
 */
export function criarMapa(tamanho = 512, minAltura = -50, maxAltura = 350) {
    const total = tamanho * tamanho;
    return {
        tamanho,
        minAltura,
        maxAltura,
        estilo: 'estepe_fria',
        sementeEstilo: 70046,
        tipoBase: 'plano',
        semente: 70046,
        base: new Float32Array(total),
        escultura: new Float32Array(total),
        assentamento: new Float32Array(total),
        final: new Float32Array(total),
        neve: new Float32Array(total),
        sedimento: new Float32Array(total),
        rochaMapa: new Uint8Array(total),
        tomCor: new Uint8Array(total * 3),
        tomForca: new Uint8Array(total),
        pesosRegioes: {},
        regioes: [],
        mar: { ativo: false, nivel: 0 },
        bonecos: [{ x: Math.round(tamanho * 0.5), z: Math.round(tamanho * 0.5) }],
        marcadores: [],
    };
}

/** Reinicia o mapa para plano no tamanho escolhido (512 ou 1024). */
export function redimensionarMapa(mapa, novoTamanho) {
    const total = novoTamanho * novoTamanho;
    mapa.tamanho = novoTamanho;
    mapa.tipoBase = 'plano';
    mapa.base = new Float32Array(total);
    mapa.escultura = new Float32Array(total);
    mapa.assentamento = new Float32Array(total);
    mapa.final = new Float32Array(total);
    mapa.neve = new Float32Array(total);
    mapa.sedimento = new Float32Array(total);
    mapa.rochaMapa = new Uint8Array(total);
    mapa.tomCor = new Uint8Array(total * 3);
    mapa.tomForca = new Uint8Array(total);
    mapa.pesosRegioes = {};
    mapa.regioes = [];
    mapa.mar = { ativo: false, nivel: 0 };
    mapa.bonecos = [{ x: Math.round(novoTamanho * 0.5), z: Math.round(novoTamanho * 0.5) }];
    mapa.marcadores = [];
}

/** Zera o mapa mantendo o tamanho atual. */
export function limparMapaPlano(mapa) {
    redimensionarMapa(mapa, mapa.tamanho);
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

/** Recalcula a altura final = BASE + ESCULTURA + ASSENTAMENTO respeitando os limites. */
export function recalcularFinal(mapa, area = null) {
    const { base, escultura, assentamento, final, minAltura, maxAltura, tamanho } = mapa;
    if (!area) {
        for (let i = 0; i < final.length; i++) {
            const h = base[i] + escultura[i] + assentamento[i];
            final[i] = h < minAltura ? minAltura : (h > maxAltura ? maxAltura : h);
        }
        return;
    }
    const x0 = Math.max(0, area.x0);
    const z0 = Math.max(0, area.z0);
    const x1 = Math.min(tamanho - 1, area.x1);
    const z1 = Math.min(tamanho - 1, area.z1);
    for (let z = z0; z <= z1; z++) {
        const lin = z * tamanho;
        for (let x = x0; x <= x1; x++) {
            const i = lin + x;
            const h = base[i] + escultura[i] + assentamento[i];
            final[i] = h < minAltura ? minAltura : (h > maxAltura ? maxAltura : h);
        }
    }
}

/**
 * Recompõe os mapas de tom (cor + força por ponto) misturando pelos pesos das regiões.
 * Roda em poucos milissegundos e não mexe nas alturas.
 */
export function recomputarTonsMapa(mapa, area = null) {
    const tam = mapa.tamanho;
    const x0 = area ? Math.max(0, area.x0) : 0;
    const z0 = area ? Math.max(0, area.z0) : 0;
    const x1 = area ? Math.min(tam - 1, area.x1) : tam - 1;
    const z1 = area ? Math.min(tam - 1, area.z1) : tam - 1;

    const ativas = [];
    for (let r = 0; r < mapa.regioes.length; r++) {
        const reg = mapa.regioes[r];
        const pesoArr = mapa.pesosRegioes[reg.codigo];
        const forca = reg.tomForca || 0;
        if (!pesoArr || forca <= 0.001) continue;
        const rgb = hexParaRgb01(reg.tomCor || '#8b9376');
        ativas.push({ pesoArr, forca, r: rgb[0], g: rgb[1], b: rgb[2] });
    }

    const tomCor = mapa.tomCor;
    const tomForca = mapa.tomForca;

    if (ativas.length === 0) {
        for (let z = z0; z <= z1; z++) {
            const lin = z * tam;
            for (let x = x0; x <= x1; x++) {
                tomForca[lin + x] = 0;
            }
        }
        return;
    }

    for (let z = z0; z <= z1; z++) {
        const lin = z * tam;
        for (let x = x0; x <= x1; x++) {
            const i = lin + x;
            let sr = 0, sg = 0, sb = 0, sPeso = 0, sForca = 0;
            for (let k = 0; k < ativas.length; k++) {
                const a = ativas[k];
                const w = a.pesoArr[i] / 255;
                if (w <= 0) continue;
                const wf = w * a.forca;
                sr += a.r * wf;
                sg += a.g * wf;
                sb += a.b * wf;
                sPeso += wf;
                sForca += wf;
            }
            if (sPeso > 0.001) {
                const off = i * 3;
                tomCor[off] = Math.min(255, Math.round((sr / sPeso) * 255));
                tomCor[off + 1] = Math.min(255, Math.round((sg / sPeso) * 255));
                tomCor[off + 2] = Math.min(255, Math.round((sb / sPeso) * 255));
                tomForca[i] = Math.min(255, Math.round(Math.min(1, sForca) * 255));
            } else {
                tomForca[i] = 0;
            }
        }
    }
}

/** Retorna a região com maior peso no ponto (x, z), ou null se não houver. */
export function regiaoEm(mapa, x, z) {
    if (!mapa.regioes || mapa.regioes.length === 0) return null;
    const max = mapa.tamanho - 1;
    const ix = Math.max(0, Math.min(max, Math.round(x)));
    const iz = Math.max(0, Math.min(max, Math.round(z)));
    const idx = iz * mapa.tamanho + ix;

    let melhor = null;
    let maiorPeso = 18; // mínimo ~7% pra evitar seleção fantasma
    for (let i = 0; i < mapa.regioes.length; i++) {
        const reg = mapa.regioes[i];
        const arr = mapa.pesosRegioes[reg.codigo];
        if (!arr) continue;
        const p = arr[idx];
        if (p > maiorPeso) {
            maiorPeso = p;
            melhor = reg;
        }
    }
    return melhor;
}

/** Compatibilidade com comando legado "base". */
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

/** Retorna a componente vertical ny da normal em (x, z): 1 = plano, 0 = parede vertical. */
export function inclinacaoEm(mapa, x, z) {
    const tam = mapa.tamanho;
    const max = tam - 1;
    const ix = Math.max(0, Math.min(max, Math.round(x)));
    const iz = Math.max(0, Math.min(max, Math.round(z)));
    const xE = ix > 0 ? ix - 1 : 0;
    const xD = ix < max ? ix + 1 : max;
    const zC = iz > 0 ? iz - 1 : 0;
    const zB = iz < max ? iz + 1 : max;
    const f = mapa.final;
    const sx = (f[iz * tam + xD] - f[iz * tam + xE]) / ((xD - xE) || 1);
    const sz = (f[zB * tam + ix] - f[zC * tam + ix]) / ((zB - zC) || 1);
    return 1 / Math.sqrt(sx * sx + 1 + sz * sz);
}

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

/** Encontra onde um raio toca o terreno andando pela grade com refinamento binário. */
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
