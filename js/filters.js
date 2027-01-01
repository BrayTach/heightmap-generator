import { createNoise2D } from 'https://cdn.jsdelivr.net/npm/simplex-noise@4.0.3/+esm';

/**
 * Apply a terrain filter to heightData in-place.
 * @param {Float32Array} data - height values [0,1]
 * @param {number} size - map width/height
 * @param {string} type - filter name
 * @param {number} strength - 0..1
 */
export function applyFilter(data, size, type, strength) {
    switch (type) {
        case 'smooth': return smooth(data, size, strength);
        case 'sharpen': return sharpen(data, size, strength);
        case 'erode': return erode(data, size, strength);
        case 'terrace': return terrace(data, size, strength);
        case 'ridged': return ridged(data, size, strength);
        case 'invert': return invert(data, size, strength);
        case 'clamp': return clamp(data, size, strength);
        case 'normalize': return normalize(data, size, strength);
        case 'noise': return addNoise(data, size, strength);
        case 'hydraulic': return hydraulic(data, size, strength);
        default: return;
    }
}

function idx(x, y, width, height = width) {
    const cx = x < 0 ? 0 : (x >= width ? width - 1 : x);
    const cy = y < 0 ? 0 : (y >= height ? height - 1 : y);
    return cy * width + cx;
}

function mulberry32(seed) {
    let s = seed | 0;
    return function () {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function smooth(data, size, strength) {
    const passes = Math.max(1, Math.round(strength * 8));
    const copy = new Float32Array(data.length);

    for (let p = 0; p < passes; p++) {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const c = data[idx(x, y, size)];
                const n = data[idx(x, y - 1, size)];
                const s = data[idx(x, y + 1, size)];
                const w = data[idx(x - 1, y, size)];
                const e = data[idx(x + 1, y, size)];
                const nw = data[idx(x - 1, y - 1, size)];
                const ne = data[idx(x + 1, y - 1, size)];
                const sw = data[idx(x - 1, y + 1, size)];
                const se = data[idx(x + 1, y + 1, size)];
                copy[idx(x, y, size)] = (c * 4 + n + s + w + e + nw * 0.5 + ne * 0.5 + sw * 0.5 + se * 0.5) / 10;
            }
        }
        data.set(copy);
    }
}

function sharpen(data, size, strength) {
    const blurred = new Float32Array(data);
    smooth(blurred, size, 0.2);

    const amount = strength * 2;
    for (let i = 0; i < data.length; i++) {
        data[i] = Math.max(0, Math.min(1, data[i] + (data[i] - blurred[i]) * amount));
    }
}

/**
 * Erosão térmica (encosta) sem dependência de DOM — roda tanto na página quanto em Web Worker.
 * Aceita grade retangular (width x height) e opcionalmente acumula deposição em `sedimento`.
 */
export function erosaoTermica(data, width, height = width, opts = {}) {
    const iterations = opts.iterations ?? 10;
    const talus = opts.talus ?? 0.004;
    const transferRate = opts.transferRate ?? 0.3;
    const radius = opts.radius ?? 1;
    const strength = opts.strength ?? 0.5;
    const sedimento = opts.sedimento || null;

    const passes = Math.max(1, Math.round(iterations * strength));
    const offsets = [];
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (dx * dx + dy * dy <= radius * radius) {
                offsets.push([dx, dy]);
            }
        }
    }

    const lowIdx = new Int32Array(offsets.length);
    const lowDrop = new Float32Array(offsets.length);

    for (let p = 0; p < passes; p++) {
        for (let y = radius; y < height - radius; y++) {
            const lin = y * width;
            for (let x = radius; x < width - radius; x++) {
                const ci = lin + x;
                const h = data[ci];

                let minH = h;
                let count = 0;
                let totalDrop = 0;

                for (let k = 0; k < offsets.length; k++) {
                    const ni = (y + offsets[k][1]) * width + (x + offsets[k][0]);
                    const nh = data[ni];
                    if (nh < h) {
                        const drop = h - nh;
                        lowIdx[count] = ni;
                        lowDrop[count] = drop;
                        count++;
                        totalDrop += drop;
                        if (nh < minH) minH = nh;
                    }
                }

                const diff = h - minH;
                if (diff > talus && count > 0 && totalDrop > 0) {
                    const transfer = (diff - talus) * transferRate * strength;
                    data[ci] -= transfer;
                    for (let k = 0; k < count; k++) {
                        const share = (lowDrop[k] / totalDrop) * transfer;
                        const ni = lowIdx[k];
                        data[ni] += share;
                        if (sedimento) sedimento[ni] += share * 18;
                    }
                }
            }
        }
    }
}

function erode(data, size, strength) {
    const iterations = parseInt(document.getElementById('erodeIterations').value, 10);
    const talus = parseFloat(document.getElementById('erodeTalus').value);
    const transferRate = parseFloat(document.getElementById('erodeTransfer').value);
    const radius = parseInt(document.getElementById('erodeRadius').value, 10);
    erosaoTermica(data, size, size, { iterations, talus, transferRate, radius, strength });
}

function terrace(data, size, strength) {
    const levels = Math.max(2, Math.round(3 + strength * 15));
    for (let i = 0; i < data.length; i++) {
        const original = data[i];
        const stepped = Math.round(original * levels) / levels;
        data[i] = original + (stepped - original) * strength;
    }
}

function ridged(data, size, strength) {
    for (let i = 0; i < data.length; i++) {
        const original = data[i];
        const centered = original * 2 - 1;
        const ridge = 1 - Math.abs(centered);
        data[i] = original + (ridge - original) * strength;
    }
}

function invert(data, size, strength) {
    for (let i = 0; i < data.length; i++) {
        const inverted = 1 - data[i];
        data[i] = data[i] + (inverted - data[i]) * strength;
    }
}

function clamp(data, size, strength) {
    const low = strength * 0.3;
    const high = 1 - strength * 0.3;
    for (let i = 0; i < data.length; i++) {
        if (data[i] < low) {
            data[i] = data[i] + (low - data[i]) * strength;
        } else if (data[i] > high) {
            data[i] = data[i] + (high - data[i]) * strength;
        }
    }
}

function normalize(data, size, strength) {
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < data.length; i++) {
        if (data[i] < min) min = data[i];
        if (data[i] > max) max = data[i];
    }
    const range = max - min || 1;
    for (let i = 0; i < data.length; i++) {
        const normalized = (data[i] - min) / range;
        data[i] = data[i] + (normalized - data[i]) * strength;
    }
}

function addNoise(data, size, strength) {
    const nSeed = parseInt(document.getElementById('noiseSeed').value, 10) || 0;
    const nOctaves = parseInt(document.getElementById('noiseOctaves').value, 10);
    const nScale = parseFloat(document.getElementById('noiseScale').value);
    const nPersistence = parseFloat(document.getElementById('noisePersistence').value);
    const nLacunarity = parseFloat(document.getElementById('noiseLacunarity').value);

    const prng = mulberry32(nSeed);
    const noise2D = createNoise2D(prng);

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let total = 0;
            let amplitude = 1;
            let frequency = 1;
            let maxAmplitude = 0;

            for (let o = 0; o < nOctaves; o++) {
                const sx = (x / nScale) * frequency;
                const sy = (y / nScale) * frequency;
                total += noise2D(sx, sy) * amplitude;
                maxAmplitude += amplitude;
                amplitude *= nPersistence;
                frequency *= nLacunarity;
            }

            const noiseVal = total / maxAmplitude;
            const i = y * size + x;
            data[i] = Math.max(0, Math.min(1, data[i] + noiseVal * strength * 0.5));
        }
    }
}

function sampleHeightRect(data, width, height, x, y) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const cx0 = x0 < 0 ? 0 : (x0 >= width ? width - 1 : x0);
    const cy0 = y0 < 0 ? 0 : (y0 >= height ? height - 1 : y0);
    const x1 = cx0 + 1 < width ? cx0 + 1 : width - 1;
    const y1 = cy0 + 1 < height ? cy0 + 1 : height - 1;
    const fx = x - x0;
    const fy = y - y0;

    const h00 = data[cy0 * width + cx0];
    const h10 = data[cy0 * width + x1];
    const h01 = data[y1 * width + cx0];
    const h11 = data[y1 * width + x1];

    return h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy;
}

function computeGradientRect(data, width, height, x, y) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const cx0 = x0 < 0 ? 0 : (x0 >= width ? width - 1 : x0);
    const cy0 = y0 < 0 ? 0 : (y0 >= height ? height - 1 : y0);
    const x1 = cx0 + 1 < width ? cx0 + 1 : width - 1;
    const y1 = cy0 + 1 < height ? cy0 + 1 : height - 1;
    const fx = x - x0;
    const fy = y - y0;

    const h00 = data[cy0 * width + cx0];
    const h10 = data[cy0 * width + x1];
    const h01 = data[y1 * width + cx0];
    const h11 = data[y1 * width + x1];

    return {
        gx: (h10 - h00) * (1 - fy) + (h11 - h01) * fy,
        gy: (h01 - h00) * (1 - fx) + (h11 - h10) * fx,
    };
}

/**
 * Erosão hídrica (água cavando vales e acumulando terra fina embaixo) sem dependência de DOM.
 * Aceita grade retangular (width x height) e opcionalmente acumula deposição em `sedimento`.
 */
export function erosaoHidraulica(data, width, height = width, opts = {}) {
    if (width < 4 || height < 4) return;
    const numDroplets = opts.numDroplets ?? 10000;
    const maxLife = opts.maxLife ?? 65;
    const inertia = opts.inertia ?? 0.12;
    const sedimentCap = opts.sedimentCap ?? 6;
    const erosionRate = opts.erosionRate ?? 0.08;
    const depositRate = opts.depositRate ?? 0.12;
    const evapRate = opts.evapRate ?? 0.02;
    const radius = opts.radius ?? 2;
    const seed = opts.seed ?? 42;
    const sedimento = opts.sedimento || null;

    // Pré-calcula pesos do pincel de erosão para ficar leve no celular
    const brushDx = [];
    const brushDy = [];
    const brushW = [];
    let somaW = 0;
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
            const d = Math.hypot(dx, dy);
            if (d <= radius) {
                const w = Math.max(0.01, radius - d + 0.25);
                brushDx.push(dx);
                brushDy.push(dy);
                brushW.push(w);
                somaW += w;
            }
        }
    }
    for (let i = 0; i < brushW.length; i++) brushW[i] /= somaW;

    const rng = mulberry32(seed);
    const maxX = width - 2;
    const maxY = height - 2;

    for (let drop = 0; drop < numDroplets; drop++) {
        let posX = rng() * (width - 3) + 1;
        let posY = rng() * (height - 3) + 1;
        let dirX = 0;
        let dirY = 0;
        let speed = 1;
        let water = 1;
        let sediment = 0;

        for (let step = 0; step < maxLife; step++) {
            const xi = Math.floor(posX);
            const yi = Math.floor(posY);

            const grad = computeGradientRect(data, width, height, posX, posY);
            dirX = dirX * inertia - grad.gx * (1 - inertia);
            dirY = dirY * inertia - grad.gy * (1 - inertia);

            const len = Math.hypot(dirX, dirY);
            if (len > 0.0001) {
                dirX /= len;
                dirY /= len;
            } else {
                const ang = rng() * Math.PI * 2;
                dirX = Math.cos(ang);
                dirY = Math.sin(ang);
            }

            const newX = posX + dirX;
            const newY = posY + dirY;
            if (newX < 1 || newX >= maxX || newY < 1 || newY >= maxY) break;

            const oldH = sampleHeightRect(data, width, height, posX, posY);
            const newH = sampleHeightRect(data, width, height, newX, newY);
            const deltaH = newH - oldH;
            const capacity = Math.max(-deltaH, 0.002) * speed * water * sedimentCap;

            if (sediment > capacity || deltaH > 0) {
                const dep = deltaH > 0
                    ? Math.min(sediment, deltaH)
                    : (sediment - capacity) * depositRate;
                sediment -= dep;

                const fx = posX - xi;
                const fy = posY - yi;
                const w00 = (1 - fx) * (1 - fy);
                const w10 = fx * (1 - fy);
                const w01 = (1 - fx) * fy;
                const w11 = fx * fy;
                const i00 = yi * width + xi;
                data[i00] += dep * w00;
                data[i00 + 1] += dep * w10;
                data[i00 + width] += dep * w01;
                data[i00 + width + 1] += dep * w11;

                if (sedimento) {
                    const s = dep * 65;
                    sedimento[i00] += s * w00;
                    sedimento[i00 + 1] += s * w10;
                    sedimento[i00 + width] += s * w01;
                    sedimento[i00 + width + 1] += s * w11;
                }
            } else {
                const erodeAmt = Math.min((capacity - sediment) * erosionRate, -deltaH);
                for (let k = 0; k < brushW.length; k++) {
                    const ex = xi + brushDx[k];
                    const ey = yi + brushDy[k];
                    if (ex < 0 || ex >= width || ey < 0 || ey >= height) continue;
                    const ei = ey * width + ex;
                    data[ei] = Math.max(0, data[ei] - erodeAmt * brushW[k]);
                }
                sediment += erodeAmt;
            }

            speed = Math.sqrt(Math.max(0, speed * speed - deltaH * 4));
            water *= (1 - evapRate);
            posX = newX;
            posY = newY;
            if (water < 0.005 || speed < 0.005) break;
        }
    }

    for (let i = 0; i < data.length; i++) {
        if (data[i] < 0) data[i] = 0;
        else if (data[i] > 1) data[i] = 1;
    }
}

function hydraulic(data, size, strength) {
    const numDroplets = parseInt(document.getElementById('hydDroplets').value, 10);
    const maxLife = parseInt(document.getElementById('hydLife').value, 10);
    const inertia = parseFloat(document.getElementById('hydInertia').value);
    const sedimentCap = parseFloat(document.getElementById('hydCapacity').value);
    const erosionRate = parseFloat(document.getElementById('hydErosion').value) * strength;
    const depositRate = parseFloat(document.getElementById('hydDeposit').value);
    const evapRate = parseFloat(document.getElementById('hydEvaporation').value);
    const radius = parseInt(document.getElementById('hydRadius').value, 10);
    erosaoHidraulica(data, size, size, {
        numDroplets, maxLife, inertia, sedimentCap, erosionRate, depositRate, evapRate, radius, seed: 42,
    });
}
