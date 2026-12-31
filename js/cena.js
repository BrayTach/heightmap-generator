import * as THREE from 'three';
import { getTerrainColor, getSlopeColor } from './terrain3d.js';
import { alturaEm, metrosParaNorm } from './mapa.js';

const ANEL_SEGMENTOS = 64;

/**
 * Inicializa a cena 3D em tela cheia do Forja (1 unidade = 1 metro).
 */
export function criarCena(container) {
    const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor(0x8ecae6);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x8ecae6, 0.0012);

    const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 2200);

    // Iluminação natural de dia aberto
    const sol = new THREE.DirectionalLight(0xfff7e8, 1.25);
    sol.position.set(280, 420, 180);
    scene.add(sol);

    const ambiente = new THREE.AmbientLight(0x6d8299, 0.58);
    scene.add(ambiente);

    const hemisferio = new THREE.HemisphereLight(0x9bd3f0, 0x3b4d35, 0.38);
    scene.add(hemisferio);

    // Faixa circular do pincel projetada no chão (visível mesmo em telas densas)
    const anel = criarAnelPincel();
    scene.add(anel.mesh);

    let malhaTerreno = null;
    let ultimoW = 0;
    let ultimoH = 0;

    function ajustarTamanho() {
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w === 0 || h === 0 || (w === ultimoW && h === ultimoH)) return;
        ultimoW = w;
        ultimoH = h;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }

    const observer = new ResizeObserver(ajustarTamanho);
    observer.observe(container);
    ajustarTamanho();

    /** Reconstrói a malha do terreno em escala real (0..tamanho-1 metros). */
    function atualizarTerreno(mapa) {
        if (malhaTerreno) {
            malhaTerreno.geometry.dispose();
            malhaTerreno.material.dispose();
            scene.remove(malhaTerreno);
        }

        const tam = mapa.tamanho;
        const maxCoord = tam - 1;
        // Até o Pedido 2 (blocos com LOD), mantém 512x512 vértices mesmo em mapa 1024
        const segs = tam > 512 ? 511 : maxCoord;
        const ladoVerts = segs + 1;

        const geo = new THREE.PlaneGeometry(maxCoord, maxCoord, segs, segs);
        geo.rotateX(-Math.PI / 2);
        // Coloca o canto noroeste exatamente em (0, 0)
        geo.translate(maxCoord * 0.5, 0, maxCoord * 0.5);

        const pos = geo.attributes.position.array;
        const passo = maxCoord / segs;

        for (let iz = 0; iz < ladoVerts; iz++) {
            const mz = iz * passo;
            for (let ix = 0; ix < ladoVerts; ix++) {
                const mx = ix * passo;
                const i = iz * ladoVerts + ix;
                pos[i * 3 + 1] = tam <= 512 ? mapa.final[i] : alturaEm(mapa, mx, mz);
            }
        }

        geo.computeVertexNormals();

        const normais = geo.attributes.normal.array;
        const cores = new Float32Array(pos.length);
        const nivelAgua = metrosParaNorm(mapa, -15);

        for (let i = 0; i < ladoVerts * ladoVerts; i++) {
            const hNorm = metrosParaNorm(mapa, pos[i * 3 + 1]);
            const ny = normais[i * 3 + 1];
            const inclinacao = 1 - Math.max(0, ny);
            const inclinacaoSuave = inclinacao * inclinacao * (3 - 2 * inclinacao);

            const corAltura = getTerrainColor(hNorm, nivelAgua, 'default');
            const corEncosta = getSlopeColor(inclinacaoSuave, hNorm, nivelAgua, 'default');

            cores[i * 3] = corAltura.r + (corEncosta.r - corAltura.r) * inclinacaoSuave;
            cores[i * 3 + 1] = corAltura.g + (corEncosta.g - corAltura.g) * inclinacaoSuave;
            cores[i * 3 + 2] = corAltura.b + (corEncosta.b - corAltura.b) * inclinacaoSuave;
        }

        geo.setAttribute('color', new THREE.Float32BufferAttribute(cores, 3));
        const mat = new THREE.MeshLambertMaterial({ vertexColors: true });

        malhaTerreno = new THREE.Mesh(geo, mat);
        scene.add(malhaTerreno);
    }

    /** Atualiza posição, raio e cor do círculo do pincel na superfície do terreno. */
    function atualizarAnel(mapa, ponto, raio, estadoAcao) {
        if (!ponto) {
            anel.mesh.visible = false;
            return;
        }

        anel.mesh.visible = true;
        const cor = estadoAcao === 'subir' ? 0x5df2a8
            : (estadoAcao === 'descer' ? 0xff8a5b : 0xffffff);
        anel.material.color.setHex(cor);

        const espessura = Math.max(0.28, Math.min(2.2, ponto.distancia * 0.008));
        const rDentro = Math.max(0.2, raio - espessura * 0.5);
        const rFora = raio + espessura * 0.5;
        const elevacao = 0.25 + Math.min(1.5, ponto.distancia * 0.003);
        const max = mapa.tamanho - 1;
        const arr = anel.posicoes;

        for (let i = 0; i < ANEL_SEGMENTOS; i++) {
            const ang = (i / ANEL_SEGMENTOS) * Math.PI * 2;
            const c = Math.cos(ang);
            const s = Math.sin(ang);

            const ix1 = Math.max(0, Math.min(max, ponto.x + c * rDentro));
            const iz1 = Math.max(0, Math.min(max, ponto.z + s * rDentro));
            const iy1 = alturaEm(mapa, ix1, iz1) + elevacao;

            const ix2 = Math.max(0, Math.min(max, ponto.x + c * rFora));
            const iz2 = Math.max(0, Math.min(max, ponto.z + s * rFora));
            const iy2 = alturaEm(mapa, ix2, iz2) + elevacao;

            const base = i * 6;
            arr[base] = ix1;
            arr[base + 1] = iy1;
            arr[base + 2] = iz1;
            arr[base + 3] = ix2;
            arr[base + 4] = iy2;
            arr[base + 5] = iz2;
        }

        anel.attrPos.needsUpdate = true;
    }

    function renderizar() {
        ajustarTamanho();
        renderer.render(scene, camera);
    }

    return {
        renderer,
        scene,
        camera,
        atualizarTerreno,
        atualizarAnel,
        renderizar,
    };
}

/** Cria a geometria reutilizável de faixa circular para o cursor do pincel. */
function criarAnelPincel() {
    const posicoes = new Float32Array(ANEL_SEGMENTOS * 2 * 3);
    const indices = [];

    for (let i = 0; i < ANEL_SEGMENTOS; i++) {
        const prox = (i + 1) % ANEL_SEGMENTOS;
        const a = i * 2;
        const b = a + 1;
        const c = prox * 2;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
    }

    const geo = new THREE.BufferGeometry();
    const attrPos = new THREE.BufferAttribute(posicoes, 3);
    geo.setAttribute('position', attrPos);
    geo.setIndex(indices);

    const material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
    });

    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.visible = false;

    return { mesh, material, posicoes, attrPos };
}
