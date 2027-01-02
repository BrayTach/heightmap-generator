import * as THREE from 'three';
import { alturaEm } from './mapa.js';
import { ESTILOS } from './estilos.js';
import { criarTerrenoBlocos } from './terrenoBlocos.js';
import { criarGerenciadorPedras } from './pedras.js';
import { criarFerramentasEscala } from './escala.js';

const ANEL_SEGMENTOS = 64;

const CORES_PINCEL = {
    subir: 0x5df2a8,
    descer: 0xff8a5b,
    alisar: 0x74d4ff,
    nivelar: 0xffd166,
    penhasco: 0xd09cff,
    ondular: 0x6ef3d6,
    neve: 0xeef8ff,
};

/**
 * Inicializa a cena 3D em tela cheia do Forja (1 unidade = 1 metro).
 */
export function criarCena(container) {
    const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor(0x9ab8cc);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x9ab8cc, 0.00105);

    const camera = new THREE.PerspectiveCamera(65, 1, 0.25, 2400);

    // Iluminação natural de dia aberto frio
    const sol = new THREE.DirectionalLight(0xfff6e6, 1.25);
    sol.position.set(280, 420, 180);
    scene.add(sol);

    const ambiente = new THREE.AmbientLight(0x6d8299, 0.62);
    scene.add(ambiente);

    const hemisferio = new THREE.HemisphereLight(0xaad0e6, 0x3a4638, 0.42);
    scene.add(hemisferio);

    // Terreno em blocos 64x64 m com LOD, frustum culling e grade no shader
    const terreno = criarTerrenoBlocos(scene);

    // Plano simples e leve do mar
    const geoMar = new THREE.PlaneGeometry(1, 1);
    geoMar.rotateX(-Math.PI / 2);
    const matMar = new THREE.MeshLambertMaterial({
        color: 0x265e7e,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
    });
    const planoMar = new THREE.Mesh(geoMar, matMar);
    planoMar.visible = false;
    planoMar.renderOrder = 2;
    scene.add(planoMar);

    // Pedras soltas instanciadas
    const pedras = criarGerenciadorPedras(scene);

    // Boneco humano de 1,80 m e fita métrica
    const escala = criarFerramentasEscala(scene);

    // Faixa circular do pincel projetada no chão
    const anel = criarAnelPincel();
    scene.add(anel.mesh);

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

    function atualizarMar(mapa) {
        const ativo = Boolean(mapa.mar && mapa.mar.ativo);
        planoMar.visible = ativo;
        if (!ativo) return;
        const tam = mapa.tamanho;
        planoMar.scale.set(tam + 20, 1, tam + 20);
        planoMar.position.set((tam - 1) * 0.5, mapa.mar.nivel, (tam - 1) * 0.5);
    }

    function atualizarAmbiente(mapa) {
        const est = ESTILOS[mapa.estilo] || ESTILOS.estepe_fria;
        renderer.setClearColor(est.ceu);
        scene.fog.color.setHex(est.neblina);
    }

    /** Atualiza todo o terreno ou apenas os blocos tocados por uma pincelada/região. */
    function atualizarTerreno(mapa, alteracao) {
        atualizarAmbiente(mapa);
        atualizarMar(mapa);

        if (alteracao && alteracao.tipo === 'parcial' && alteracao.area) {
            const a = alteracao.area;
            terreno.atualizarArea(mapa, a.x0, a.z0, a.x1, a.z1);
        } else if (!alteracao || alteracao.tipo !== 'meta') {
            terreno.reconstruir(mapa, camera);
        }

        escala.sincronizarBonecos(mapa);
        escala.atualizarFitaAltura(mapa);
    }

    function atualizarPedras(mapa) {
        pedras.atualizar(mapa);
    }

    function definirGrade(ativa) {
        terreno.definirGrade(ativa);
    }

    function atualizarAnel(mapa, ponto, raio, modoCor) {
        if (!ponto) {
            anel.mesh.visible = false;
            return;
        }

        anel.mesh.visible = true;
        const cor = (modoCor && CORES_PINCEL[modoCor]) ? CORES_PINCEL[modoCor] : 0xffffff;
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

    function renderizar(mapa) {
        ajustarTamanho();
        if (mapa) {
            terreno.atualizarLOD(mapa, camera);
        }
        renderer.render(scene, camera);
    }

    return {
        renderer,
        scene,
        camera,
        escala,
        atualizarTerreno,
        atualizarMar,
        atualizarPedras,
        definirGrade,
        atualizarAnel,
        renderizar,
    };
}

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
