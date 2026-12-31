import * as THREE from 'three';
import { COLOR_PALETTES } from './terrain3d.js';
import { metrosParaNorm } from './mapa.js';

const BLOCO_TAM = 64;
const PASSOS_LOD = [1, 2, 4]; // 64x64, 32x32 e 16x16 células por bloco

// Distâncias de troca de detalhe com folga (histerese) pra não piscar
const DIST_LOD0_SAIR = 175;
const DIST_LOD0_ENTRAR = 155;
const DIST_LOD1_SAIR = 350;
const DIST_LOD1_ENTRAR = 320;

const BIT_N = 1;
const BIT_S = 2;
const BIT_W = 4;
const BIT_E = 8;

/**
 * Cria o buffer de índices com costura de borda para um nível de LOD e máscara.
 * Quando um vizinho usa LOD menos detalhado, pula os vértices ímpares da divisa
 * sem criar buracos nem fendas.
 */
function criarIndicesCosturados(celulas, mascara) {
    const lado = celulas + 1;
    const v = (ix, iz) => iz * lado + ix;
    const maskN = (mascara & BIT_N) !== 0;
    const maskS = (mascara & BIT_S) !== 0;
    const maskW = (mascara & BIT_W) !== 0;
    const maskE = (mascara & BIT_E) !== 0;

    const indices = [];

    // Miolo interno regular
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

    // Faixa Norte (iz = 0)
    if (maskN) {
        for (let ix = 0; ix < celulas; ix += 2) {
            const a = v(ix, 0);
            const c = v(ix + 2, 0);
            const d = v(ix, 1);
            const e = v(ix + 1, 1);
            const f = v(ix + 2, 1);
            if (!(ix === 0 && maskW)) indices.push(a, d, e);
            indices.push(a, e, c);
            if (!(ix === celulas - 2 && maskE)) indices.push(c, e, f);
        }
    }

    // Faixa Sul (iz = celulas - 1)
    if (maskS) {
        const zIn = celulas - 1;
        const zOut = celulas;
        for (let ix = 0; ix < celulas; ix += 2) {
            const d = v(ix, zIn);
            const e = v(ix + 1, zIn);
            const f = v(ix + 2, zIn);
            const a = v(ix, zOut);
            const c = v(ix + 2, zOut);
            if (!(ix === 0 && maskW)) indices.push(d, a, e);
            indices.push(a, c, e);
            if (!(ix === celulas - 2 && maskE)) indices.push(e, c, f);
        }
    }

    // Faixa Oeste (ix = 0)
    if (maskW) {
        for (let iz = 0; iz < celulas; iz += 2) {
            const a = v(0, iz);
            const c = v(0, iz + 2);
            const d = v(1, iz);
            const e = v(1, iz + 1);
            const f = v(1, iz + 2);
            if (!(iz === 0 && maskN)) indices.push(a, e, d);
            indices.push(a, c, e);
            if (!(iz === celulas - 2 && maskS)) indices.push(c, f, e);
        }
    }

    // Faixa Leste (ix = celulas - 1)
    if (maskE) {
        const xIn = celulas - 1;
        const xOut = celulas;
        for (let iz = 0; iz < celulas; iz += 2) {
            const d = v(xIn, iz);
            const e = v(xIn, iz + 1);
            const f = v(xIn, iz + 2);
            const a = v(xOut, iz);
            const c = v(xOut, iz + 2);
            if (!(iz === 0 && maskN)) indices.push(d, e, a);
            indices.push(a, e, c);
            if (!(iz === celulas - 2 && maskS)) indices.push(e, f, c);
        }
    }

    return new THREE.BufferAttribute(new Uint16Array(indices), 1);
}

// Pré-calcula os buffers de índice compartilhados entre todos os blocos
const INDICES_POR_LOD = PASSOS_LOD.map((passo, lod) => {
    const celulas = BLOCO_TAM / passo;
    const totalMascaras = lod === PASSOS_LOD.length - 1 ? 1 : 16;
    const lista = new Array(totalMascaras);
    for (let m = 0; m < totalMascaras; m++) {
        lista[m] = criarIndicesCosturados(celulas, m);
    }
    return lista;
});

// Paleta padrão pré-extraída (sem alocar objetos por vértice)
const PALETA = COLOR_PALETTES.default;
const AGUA_C1 = PALETA.water[0];
const AGUA_C2 = PALETA.water[1];
const PARADAS = PALETA.terrain;

function misturarHex(c1, c2, t, destino, off) {
    const r1 = (c1 >> 16) & 0xff;
    const g1 = (c1 >> 8) & 0xff;
    const b1 = c1 & 0xff;
    const r2 = (c2 >> 16) & 0xff;
    const g2 = (c2 >> 8) & 0xff;
    const b2 = c2 & 0xff;
    destino[off] = (r1 + (r2 - r1) * t) / 255;
    destino[off + 1] = (g1 + (g2 - g1) * t) / 255;
    destino[off + 2] = (b1 + (b2 - b1) * t) / 255;
}

const COR_PLANO = new Float32Array(3);
const COR_INGREME = new Float32Array(3);
misturarHex(PARADAS[0][1], PARADAS[0][2], 0.5, COR_PLANO, 0);
misturarHex(PARADAS[2][1], PARADAS[2][2], 0.5, COR_INGREME, 0);

/** Escreve a cor do vértice (altura + inclinação) direto no array, sem alocar memória. */
function escreverCorVertice(hNorm, ny, nivelAgua, cores, off) {
    if (hNorm <= nivelAgua) {
        const t = nivelAgua > 0 ? hNorm / nivelAgua : 0;
        misturarHex(AGUA_C1, AGUA_C2, t, cores, off);
        return;
    }

    const t = (hNorm - nivelAgua) / (1 - nivelAgua);
    let prev = 0;
    let c1 = PARADAS[PARADAS.length - 1][1];
    let c2 = PARADAS[PARADAS.length - 1][2];
    let local = 1;

    for (let i = 0; i < PARADAS.length; i++) {
        const lim = PARADAS[i][0];
        if (t <= lim) {
            c1 = PARADAS[i][1];
            c2 = PARADAS[i][2];
            local = (t - prev) / (lim - prev);
            break;
        }
        prev = lim;
    }

    misturarHex(c1, c2, local, cores, off);

    const inc = 1 - (ny > 0 ? ny : 0);
    const s = inc * inc * (3 - 2 * inc);
    const encR = COR_PLANO[0] + (COR_INGREME[0] - COR_PLANO[0]) * s;
    const encG = COR_PLANO[1] + (COR_INGREME[1] - COR_PLANO[1]) * s;
    const encB = COR_PLANO[2] + (COR_INGREME[2] - COR_PLANO[2]) * s;

    cores[off] += (encR - cores[off]) * s;
    cores[off + 1] += (encG - cores[off + 1]) * s;
    cores[off + 2] += (encB - cores[off + 2]) * s;
}

/**
 * Gerenciador do terreno em blocos de 64 x 64 metros com LOD sem fendas
 * e corte de blocos fora da tela (frustum culling).
 */
export function criarTerrenoBlocos(scene) {
    const grupo = new THREE.Group();
    scene.add(grupo);

    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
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

    /** Preenche posição, normal analítica e cor do bloco direto nos buffers existentes. */
    function preencherBloco(bloco, mapa) {
        const lod = bloco.lodAtual;
        const passo = PASSOS_LOD[lod];
        const celulas = BLOCO_TAM / passo;
        const lado = celulas + 1;
        const tam = mapa.tamanho;
        const max = tam - 1;
        const alturas = mapa.final;
        const nivelAgua = metrosParaNorm(mapa, -15);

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

                const h = alturas[lin + gx];
                if (h < minY) minY = h;
                if (h > maxY) maxY = h;

                // Normal calculada pela grade de alturas (emenda invisível entre blocos)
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

                escreverCorVertice(metrosParaNorm(mapa, h), ny, nivelAgua, cores, off);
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

    /** Calcula qual LOD cada bloco deve usar e aplica a costura nas divisas. */
    function atualizarLOD(mapa, camera) {
        if (blocos.length === 0) return;

        const camX = camera.position.x;
        const camY = camera.position.y;
        const camZ = camera.position.z;

        // 1. Escolhe o LOD desejado com histerese
        for (let i = 0; i < blocos.length; i++) {
            const b = blocos[i];
            const dx = b.centroX - camX;
            const dy = b.centroY - camY;
            const dz = b.centroZ - camZ;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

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

        // 2. Garante diferença máxima de 1 nível entre vizinhos (evita fendas)
        for (let passo = 0; passo < 2; passo++) {
            for (let bz = 0; bz < numBlocos; bz++) {
                const lin = bz * numBlocos;
                for (let bx = 0; bx < numBlocos; bx++) {
                    const b = blocos[lin + bx];
                    let lod = b.lodDesejado;
                    if (bz > 0 && blocos[lin - numBlocos + bx].lodDesejado + 1 < lod) {
                        lod = blocos[lin - numBlocos + bx].lodDesejado + 1;
                    }
                    if (bz < numBlocos - 1 && blocos[lin + numBlocos + bx].lodDesejado + 1 < lod) {
                        lod = blocos[lin + numBlocos + bx].lodDesejado + 1;
                    }
                    if (bx > 0 && blocos[lin + bx - 1].lodDesejado + 1 < lod) {
                        lod = blocos[lin + bx - 1].lodDesejado + 1;
                    }
                    if (bx < numBlocos - 1 && blocos[lin + bx + 1].lodDesejado + 1 < lod) {
                        lod = blocos[lin + bx + 1].lodDesejado + 1;
                    }
                    b.lodDesejado = lod;
                }
            }
        }

        // 3. Atualiza geometria e máscara de costura só onde houve mudança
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

    /** Reconstrói toda a grade de blocos (início, troca de tamanho ou nova base). */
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
                        bx,
                        bz,
                        inicioX,
                        fimX,
                        inicioZ,
                        fimZ,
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

        if (camera) {
            atualizarLOD(mapa, camera);
        }
    }

    /** Atualiza somente os blocos de 64 x 64 m tocados pela área [x0..x1, z0..z1]. */
    function atualizarArea(mapa, x0, z0, x1, z1) {
        if (blocos.length === 0 || tamanhoAtual !== mapa.tamanho) {
            reconstruir(mapa, null);
            return;
        }

        const max = mapa.tamanho - 1;
        // Margem de 1 m garante que normais na borda do bloco vizinho também atualizem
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

    return {
        reconstruir,
        atualizarArea,
        atualizarLOD,
    };
}
