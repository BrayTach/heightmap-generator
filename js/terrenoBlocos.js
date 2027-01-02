import * as THREE from 'three';
import { ESTILOS } from './estilos.js';

const BLOCO_TAM = 64;
const PASSOS_LOD = [1, 2, 4]; // 64x64, 32x32 e 16x16 células por bloco

const DIST_LOD0_SAIR = 175;
const DIST_LOD0_ENTRAR = 155;
const DIST_LOD1_SAIR = 350;
const DIST_LOD1_ENTRAR = 320;

const BIT_N = 1;
const BIT_S = 2;
const BIT_W = 4;
const BIT_E = 8;

function criarIndicesCosturados(celulas, mascara) {
    const lado = celulas + 1;
    const v = (ix, iz) => iz * lado + ix;
    const maskN = (mascara & BIT_N) !== 0;
    const maskS = (mascara & BIT_S) !== 0;
    const maskW = (mascara & BIT_W) !== 0;
    const maskE = (mascara & BIT_E) !== 0;

    const indices = [];

    const ixIni = maskW ? 1 : 0;
    const ixFim = maskE ? celulas - 1 : celulas;
    const izIni = maskN ? 1 : 0;
    const izFim = maskS ? celulas - 1 : celulas;

    for (let iz = izIni; iz < izFim; iz++) {
        for (let ix = ixIni; ix < ixFim; ix++) {
            const tl = v(ix, iz);
            const tr = v(ix + 1, iz);
            const bl = v(ix, iz + 1);
            const br = v(ix + 1, iz + 1);
            indices.push(tl, bl, tr, tr, bl, br);
        }
    }

    if (maskN) {
        for (let ix = 0; ix < celulas; ix += 2) {
            const a = v(ix, 0), c = v(ix + 2, 0);
            const d = v(ix, 1), e = v(ix + 1, 1), f = v(ix + 2, 1);
            if (!(ix === 0 && maskW)) indices.push(a, d, e);
            indices.push(a, e, c);
            if (!(ix === celulas - 2 && maskE)) indices.push(c, e, f);
        }
    }

    if (maskS) {
        const zIn = celulas - 1, zOut = celulas;
        for (let ix = 0; ix < celulas; ix += 2) {
            const d = v(ix, zIn), e = v(ix + 1, zIn), f = v(ix + 2, zIn);
            const a = v(ix, zOut), c = v(ix + 2, zOut);
            if (!(ix === 0 && maskW)) indices.push(d, a, e);
            indices.push(a, c, e);
            if (!(ix === celulas - 2 && maskE)) indices.push(e, c, f);
        }
    }

    if (maskW) {
        for (let iz = 0; iz < celulas; iz += 2) {
            const a = v(0, iz), c = v(0, iz + 2);
            const d = v(1, iz), e = v(1, iz + 1), f = v(1, iz + 2);
            if (!(iz === 0 && maskN)) indices.push(a, e, d);
            indices.push(a, c, e);
            if (!(iz === celulas - 2 && maskS)) indices.push(c, f, e);
        }
    }

    if (maskE) {
        const xIn = celulas - 1, xOut = celulas;
        for (let iz = 0; iz < celulas; iz += 2) {
            const d = v(xIn, iz), e = v(xIn, iz + 1), f = v(xIn, iz + 2);
            const a = v(xOut, iz), c = v(xOut, iz + 2);
            if (!(iz === 0 && maskN)) indices.push(d, e, a);
            indices.push(a, e, c);
            if (!(iz === celulas - 2 && maskS)) indices.push(e, f, c);
        }
    }

    return new THREE.BufferAttribute(new Uint16Array(indices), 1);
}

const INDICES_POR_LOD = PASSOS_LOD.map((passo, lod) => {
    const celulas = BLOCO_TAM / passo;
    const totalMascaras = lod === PASSOS_LOD.length - 1 ? 1 : 16;
    const lista = new Array(totalMascaras);
    for (let m = 0; m < totalMascaras; m++) {
        lista[m] = criarIndicesCosturados(celulas, m);
    }
    return lista;
});

function smoothstep(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
}

/** Variação natural rápida por coordenada (sem alocar memória). */
function variacaoNatural(x, z) {
    const a = Math.sin(x * 0.047 + z * 0.031) * Math.cos(z * 0.053 - x * 0.029);
    const b = Math.sin(x * 0.19 - z * 0.17) * 0.35;
    return 0.5 + (a * 0.65 + b) * 0.5;
}

/**
 * Escreve a cor do vértice usando o estilo, rocha automática em encosta íngreme,
 * acúmulo de terra fina em baixada, tom da região, faixa costeira e neve.
 */
function escreverCorVertice(gx, gz, h, ny, idx, mapa, paleta, cores, off) {
    const vNat = variacaoNatural(gx, gz);
    const cA = paleta.chaoA;
    const cB = paleta.chaoB;

    // 1. Chão base do estilo com variação natural
    let r = cA[0] + (cB[0] - cA[0]) * vNat;
    let g = cA[1] + (cB[1] - cA[1]) * vNat;
    let b = cA[2] + (cB[2] - cA[2]) * vNat;

    // 2. Terra fina acumulada nas baixadas pela erosão
    const sed = mapa.sedimento[idx];
    if (sed > 0.02) {
        const fSed = Math.min(0.65, sed * 0.85);
        const cSed = paleta.baixada;
        r += (cSed[0] - r) * fSed;
        g += (cSed[1] - g) * fSed;
        b += (cSed[2] - b) * fSed;
    }

    // 3. Tom próprio da região (pinta por cima sem apagar detalhes)
    const tomF = mapa.tomForca[idx] / 255;
    if (tomF > 0.004) {
        const toff = idx * 3;
        const tr = mapa.tomCor[toff] / 255;
        const tg = mapa.tomCor[toff + 1] / 255;
        const tb = mapa.tomCor[toff + 2] / 255;
        // Preserva leve variação clara/escura do chão
        const brilho = 0.86 + vNat * 0.28;
        r += (tr * brilho - r) * tomF;
        g += (tg * brilho - g) * tomF;
        b += (tb * brilho - b) * tomF;
    }

    // 4. Faixa costeira e fundo submerso quando o mar está ligado
    if (mapa.mar.ativo) {
        const dh = h - mapa.mar.nivel;
        if (dh < 0) {
            const prof = smoothstep(0, -6, dh);
            const cSub = paleta.submerso;
            const cPr = paleta.praia;
            const sr = cPr[0] * 0.72 + (cSub[0] - cPr[0] * 0.72) * prof;
            const sg = cPr[1] * 0.72 + (cSub[1] - cPr[1] * 0.72) * prof;
            const sb = cPr[2] * 0.72 + (cSub[2] - cPr[2] * 0.72) * prof;
            r = sr; g = sg; b = sb;
        } else if (dh < 2.8 && ny > 0.78) {
            const fPraia = (1 - smoothstep(0.3, 2.8, dh)) * smoothstep(0.76, 0.92, ny);
            const cPr = paleta.praia;
            r += (cPr[0] - r) * fPraia;
            g += (cPr[1] - g) * fPraia;
            b += (cPr[2] - b) * fPraia;
        }
    }

    // 5. Rocha automática onde é íngreme OU onde há afloramento rochoso
    const inc = 1 - (ny > 0 ? ny : 0);
    const fIngreme = smoothstep(0.11, 0.34, inc);
    const fAflor = (mapa.rochaMapa[idx] / 255) * 0.82;
    const fRocha = Math.min(1, Math.max(fIngreme, fAflor));
    if (fRocha > 0.01) {
        const cR1 = paleta.rocha;
        const cR2 = paleta.rochaEscura;
        const vr = Math.max(0, Math.min(1, vNat * 1.1 - inc * 0.4));
        const rr = cR2[0] + (cR1[0] - cR2[0]) * vr;
        const rg = cR2[1] + (cR1[1] - cR2[1]) * vr;
        const rb = cR2[2] + (cR1[2] - cR2[2]) * vr;
        r += (rr - r) * fRocha;
        g += (rg - g) * fRocha;
        b += (rb - b) * fRocha;
    }

    // 6. Neve (camada 0..1; não segura em parede íngreme!)
    const neveBruta = mapa.neve[idx];
    if (neveBruta > 0.01) {
        const retencao = smoothstep(0.60, 0.82, ny);
        let n = neveBruta * retencao;
        if (n > 0.02) {
            // Neve leve (~0.3) deixa manchas do chão aparecerem; 1.0 cobre forte
            const quebra = smoothstep(0.15, 0.85, n + (vNat - 0.5) * 0.35 * (1 - n));
            const fNeve = Math.min(1, n * 0.55 + quebra * 0.55);
            const cN = paleta.neve;
            r += (cN[0] - r) * fNeve;
            g += (cN[1] - g) * fNeve;
            b += (cN[2] - b) * fNeve;
        }
    }

    cores[off] = r < 0 ? 0 : (r > 1 ? 1 : r);
    cores[off + 1] = g < 0 ? 0 : (g > 1 ? 1 : g);
    cores[off + 2] = b < 0 ? 0 : (b > 1 ? 1 : b);
}

/** Cria o material do terreno com grade de 1m / 10m / 100m no shader (custo quase zero). */
function criarMaterialTerreno() {
    const uGradeAtiva = { value: 0.0 };
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });

    material.onBeforeCompile = (shader) => {
        shader.uniforms.uGradeAtiva = uGradeAtiva;

        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vPosMundo;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPosMundo = transformed;');

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uGradeAtiva;\nvarying vec3 vPosMundo;')
            .replace('#include <dithering_fragment>', `
                if (uGradeAtiva > 0.5) {
                    float distG = distance(cameraPosition, vPosMundo);
                    vec2 g1 = abs(fract(vPosMundo.xz - 0.5) - 0.5) / max(fwidth(vPosMundo.xz), vec2(0.0001));
                    float l1 = (1.0 - min(min(g1.x, g1.y), 1.0)) * (1.0 - smoothstep(18.0, 52.0, distG)) * 0.34;

                    vec2 p10 = vPosMundo.xz * 0.1;
                    vec2 g10 = abs(fract(p10 - 0.5) - 0.5) / max(fwidth(p10), vec2(0.0001));
                    float l10 = (1.0 - min(min(g10.x, g10.y), 1.0)) * (1.0 - smoothstep(115.0, 270.0, distG)) * 0.48;

                    vec2 p100 = vPosMundo.xz * 0.01;
                    vec2 g100 = abs(fract(p100 - 0.5) - 0.5) / max(fwidth(p100), vec2(0.0001));
                    float l100 = (1.0 - min(min(g100.x, g100.y), 1.0)) * 0.68;

                    float gMix = clamp(max(l1, max(l10, l100)), 0.0, 0.78);
                    vec3 gCor = l100 > max(l10, l1) ? vec3(0.98, 0.86, 0.36) : vec3(0.92, 0.96, 1.0);
                    gl_FragColor.rgb = mix(gl_FragColor.rgb, gCor, gMix);
                }
                #include <dithering_fragment>
            `);
    };

    return { material, uGradeAtiva };
}

/**
 * Gerenciador do terreno em blocos de 64 x 64 metros com LOD sem fendas,
 * frustum culling e grade de escala 1m / 10m / 100m.
 */
export function criarTerrenoBlocos(scene) {
    const grupo = new THREE.Group();
    scene.add(grupo);

    const { material, uGradeAtiva } = criarMaterialTerreno();
    let blocos = [];
    let numBlocos = 0;
    let tamanhoAtual = 0;

    function limparBlocos() {
        for (let i = 0; i < blocos.length; i++) {
            const b = blocos[i];
            if (b.mesh.geometry) b.mesh.geometry.dispose();
            grupo.remove(b.mesh);
        }
        blocos = [];
        numBlocos = 0;
    }

    function criarGeometriaParaLOD(lod) {
        const celulas = BLOCO_TAM / PASSOS_LOD[lod];
        const totalVerts = (celulas + 1) * (celulas + 1);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(totalVerts * 3), 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(totalVerts * 3), 3));
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(totalVerts * 3), 3));
        geo.setIndex(INDICES_POR_LOD[lod][0]);
        geo.boundingBox = new THREE.Box3();
        geo.boundingSphere = new THREE.Sphere();
        return geo;
    }

    function preencherBloco(bloco, mapa) {
        const lod = bloco.lodAtual;
        const passo = PASSOS_LOD[lod];
        const celulas = BLOCO_TAM / passo;
        const lado = celulas + 1;
        const tam = mapa.tamanho;
        const max = tam - 1;
        const alturas = mapa.final;
        const estilo = ESTILOS[mapa.estilo] || ESTILOS.estepe_fria;
        const paleta = estilo.cores;

        const geo = bloco.mesh.geometry;
        const pos = geo.attributes.position.array;
        const norm = geo.attributes.normal.array;
        const cores = geo.attributes.color.array;

        let minY = Infinity;
        let maxY = -Infinity;
        let v = 0;

        for (let iz = 0; iz < lado; iz++) {
            const gz = Math.min(max, bloco.inicioZ + iz * passo);
            const gzCima = gz > 0 ? gz - 1 : 0;
            const gzBaixo = gz < max ? gz + 1 : max;
            const dzSpan = (gzBaixo - gzCima) || 1;
            const lin = gz * tam;
            const linCima = gzCima * tam;
            const linBaixo = gzBaixo * tam;

            for (let ix = 0; ix < lado; ix++) {
                const gx = Math.min(max, bloco.inicioX + ix * passo);
                const gxEsq = gx > 0 ? gx - 1 : 0;
                const gxDir = gx < max ? gx + 1 : max;
                const dxSpan = (gxDir - gxEsq) || 1;

                const idx = lin + gx;
                const h = alturas[idx];
                if (h < minY) minY = h;
                if (h > maxY) maxY = h;

                const sx = (alturas[lin + gxDir] - alturas[lin + gxEsq]) / dxSpan;
                const sz = (alturas[linBaixo + gx] - alturas[linCima + gx]) / dzSpan;
                const invLen = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
                const nx = -sx * invLen;
                const ny = invLen;
                const nz = -sz * invLen;

                const off = v * 3;
                pos[off] = gx;
                pos[off + 1] = h;
                pos[off + 2] = gz;

                norm[off] = nx;
                norm[off + 1] = ny;
                norm[off + 2] = nz;

                escreverCorVertice(gx, gz, h, ny, idx, mapa, paleta, cores, off);
                v++;
            }
        }

        geo.attributes.position.needsUpdate = true;
        geo.attributes.normal.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;

        bloco.centroY = (minY + maxY) * 0.5;
        bloco.caixa.min.set(bloco.inicioX, minY - 1, bloco.inicioZ);
        bloco.caixa.max.set(bloco.fimX, maxY + 1, bloco.fimZ);
        geo.boundingBox.copy(bloco.caixa);
        bloco.caixa.getBoundingSphere(geo.boundingSphere);
    }

    function atualizarLOD(mapa, camera) {
        if (blocos.length === 0) return;

        const camX = camera.position.x;
        const camY = camera.position.y;
        const camZ = camera.position.z;

        for (let i = 0; i < blocos.length; i++) {
            const b = blocos[i];
            const dist = Math.hypot(b.centroX - camX, b.centroY - camY, b.centroZ - camZ);
            let novo = b.lodAtual;
            if (novo === 0) {
                if (dist > DIST_LOD1_SAIR) novo = 2;
                else if (dist > DIST_LOD0_SAIR) novo = 1;
            } else if (novo === 1) {
                if (dist < DIST_LOD0_ENTRAR) novo = 0;
                else if (dist > DIST_LOD1_SAIR) novo = 2;
            } else {
                if (dist < DIST_LOD0_ENTRAR) novo = 0;
                else if (dist < DIST_LOD1_ENTRAR) novo = 1;
            }
            b.lodDesejado = novo;
        }

        for (let passo = 0; passo < 2; passo++) {
            for (let bz = 0; bz < numBlocos; bz++) {
                const lin = bz * numBlocos;
                for (let bx = 0; bx < numBlocos; bx++) {
                    const b = blocos[lin + bx];
                    let lod = b.lodDesejado;
                    if (bz > 0 && blocos[lin - numBlocos + bx].lodDesejado + 1 < lod) lod = blocos[lin - numBlocos + bx].lodDesejado + 1;
                    if (bz < numBlocos - 1 && blocos[lin + numBlocos + bx].lodDesejado + 1 < lod) lod = blocos[lin + numBlocos + bx].lodDesejado + 1;
                    if (bx > 0 && blocos[lin + bx - 1].lodDesejado + 1 < lod) lod = blocos[lin + bx - 1].lodDesejado + 1;
                    if (bx < numBlocos - 1 && blocos[lin + bx + 1].lodDesejado + 1 < lod) lod = blocos[lin + bx + 1].lodDesejado + 1;
                    b.lodDesejado = lod;
                }
            }
        }

        for (let bz = 0; bz < numBlocos; bz++) {
            const lin = bz * numBlocos;
            for (let bx = 0; bx < numBlocos; bx++) {
                const b = blocos[lin + bx];
                const lod = b.lodDesejado;

                if (lod !== b.lodAtual) {
                    b.lodAtual = lod;
                    b.mascaraAtual = -1;
                    const geoAntiga = b.mesh.geometry;
                    b.mesh.geometry = criarGeometriaParaLOD(lod);
                    if (geoAntiga) geoAntiga.dispose();
                    preencherBloco(b, mapa);
                }

                let mascara = 0;
                if (lod < PASSOS_LOD.length - 1) {
                    if (bz > 0 && blocos[lin - numBlocos + bx].lodDesejado > lod) mascara |= BIT_N;
                    if (bz < numBlocos - 1 && blocos[lin + numBlocos + bx].lodDesejado > lod) mascara |= BIT_S;
                    if (bx > 0 && blocos[lin + bx - 1].lodDesejado > lod) mascara |= BIT_W;
                    if (bx < numBlocos - 1 && blocos[lin + bx + 1].lodDesejado > lod) mascara |= BIT_E;
                }

                if (mascara !== b.mascaraAtual) {
                    b.mascaraAtual = mascara;
                    b.mesh.geometry.setIndex(INDICES_POR_LOD[lod][mascara]);
                }
            }
        }
    }

    function reconstruir(mapa, camera) {
        const tam = mapa.tamanho;
        const max = tam - 1;
        const novoNum = Math.ceil(max / BLOCO_TAM);

        if (tamanhoAtual !== tam || blocos.length === 0) {
            limparBlocos();
            tamanhoAtual = tam;
            numBlocos = novoNum;

            for (let bz = 0; bz < numBlocos; bz++) {
                const inicioZ = bz * BLOCO_TAM;
                const fimZ = Math.min(max, inicioZ + BLOCO_TAM);
                for (let bx = 0; bx < numBlocos; bx++) {
                    const inicioX = bx * BLOCO_TAM;
                    const fimX = Math.min(max, inicioX + BLOCO_TAM);

                    const geo = criarGeometriaParaLOD(0);
                    const mesh = new THREE.Mesh(geo, material);
                    mesh.frustumCulled = true;
                    grupo.add(mesh);

                    blocos.push({
                        bx, bz, inicioX, fimX, inicioZ, fimZ,
                        centroX: (inicioX + fimX) * 0.5,
                        centroY: 0,
                        centroZ: (inicioZ + fimZ) * 0.5,
                        lodAtual: 0,
                        lodDesejado: 0,
                        mascaraAtual: 0,
                        caixa: new THREE.Box3(),
                        mesh,
                    });
                }
            }
        }

        for (let i = 0; i < blocos.length; i++) {
            preencherBloco(blocos[i], mapa);
        }

        if (camera) atualizarLOD(mapa, camera);
    }

    function atualizarArea(mapa, x0, z0, x1, z1) {
        if (blocos.length === 0 || tamanhoAtual !== mapa.tamanho) {
            reconstruir(mapa, null);
            return;
        }
        const max = mapa.tamanho - 1;
        const bx0 = Math.max(0, Math.floor((x0 - 1) / BLOCO_TAM));
        const bz0 = Math.max(0, Math.floor((z0 - 1) / BLOCO_TAM));
        const bx1 = Math.min(numBlocos - 1, Math.floor(Math.min(max, x1 + 1) / BLOCO_TAM));
        const bz1 = Math.min(numBlocos - 1, Math.floor(Math.min(max, z1 + 1) / BLOCO_TAM));

        for (let bz = bz0; bz <= bz1; bz++) {
            const lin = bz * numBlocos;
            for (let bx = bx0; bx <= bx1; bx++) {
                preencherBloco(blocos[lin + bx], mapa);
            }
        }
    }

    function definirGrade(ativa) {
        uGradeAtiva.value = ativa ? 1.0 : 0.0;
    }

    return {
        reconstruir,
        atualizarArea,
        atualizarLOD,
        definirGrade,
    };
}
