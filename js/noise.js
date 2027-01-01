import { createNoise2D } from 'https://cdn.jsdelivr.net/npm/simplex-noise@4.0.3/+esm';

// Mulberry32 seeded PRNG - returns function () => [0, 1)
export function mulberry32(seed) {
    let s = seed | 0;
    return function () {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Cria uma função de ruído Simplex 2D com semente fixa. */
export function criarRuido2D(semente) {
    return createNoise2D(mulberry32(semente));
}

/** Amostra ruído fractal (fBm) em [-1, 1] numa coordenada (x, z). */
export function amostrarRuidoFbm(noise2D, x, z, escala, oitavas = 3, persistencia = 0.5, lacunaridade = 2.0) {
    let total = 0;
    let amplitude = 1;
    let frequencia = 1;
    let maxAmplitude = 0;
    const invEscala = 1 / Math.max(1, escala);

    for (let o = 0; o < oitavas; o++) {
        total += noise2D(x * invEscala * frequencia, z * invEscala * frequencia) * amplitude;
        maxAmplitude += amplitude;
        amplitude *= persistencia;
        frequencia *= lacunaridade;
    }

    return maxAmplitude > 0 ? total / maxAmplitude : 0;
}

/**
 * Generate a height map using fractal Brownian motion (fBm).
 * @param {Object} params
 * @returns {Float32Array} height values normalized to [0, 1]
 */
export function generateHeightMap(params) {
    const { seed, mapSize, octaves, persistence, lacunarity, scale, panX, panY } = params;

    const noise2D = criarRuido2D(seed);

    const data = new Float32Array(mapSize * mapSize);
    let min = Infinity;
    let max = -Infinity;

    for (let y = 0; y < mapSize; y++) {
        for (let x = 0; x < mapSize; x++) {
            const value = amostrarRuidoFbm(
                noise2D,
                x + panX,
                y + panY,
                scale,
                octaves,
                persistence,
                lacunarity
            );
            const idx = y * mapSize + x;
            data[idx] = value;

            if (value < min) min = value;
            if (value > max) max = value;
        }
    }

    // Normalize to [0, 1]
    const range = max - min || 1;
    for (let i = 0; i < data.length; i++) {
        data[i] = (data[i] - min) / range;
    }

    // Apply black/white level adjustment
    const { blackLevel, whiteLevel } = params;
    if (blackLevel > 0 || whiteLevel < 1) {
        const lvlRange = whiteLevel - blackLevel || 0.001;
        for (let i = 0; i < data.length; i++) {
            data[i] = Math.max(0, Math.min(1, (data[i] - blackLevel) / lvlRange));
        }
    }

    return data;
}
