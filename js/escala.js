import * as THREE from 'three';
import { alturaEm } from './mapa.js';

/**
 * Monta um boneco humano com proporções reais e exatos 1,80 m de altura
 * (y = 0 na sola dos pés, y = 1,80 no topo da cabeça). Serve só de referência visual.
 */
function criarModeloHumano(ehPrincipal = true) {
    const grupo = new THREE.Group();

    const matPele = new THREE.MeshLambertMaterial({ color: 0xd9b092 });
    const matCabelo = new THREE.MeshLambertMaterial({ color: 0x2a211b });
    const matCasaco = new THREE.MeshLambertMaterial({ color: ehPrincipal ? 0xc86432 : 0x3b78a8 });
    const matCalca = new THREE.MeshLambertMaterial({ color: 0x2d3744 });
    const matBota = new THREE.MeshLambertMaterial({ color: 0x1a1c20 });

    const parte = (geo, mat, x, y, z, rx = 0, rz = 0) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.rotation.set(rx, 0, rz);
        grupo.add(m);
        return m;
    };

    // Botas (0.00 -> 0.09 m)
    const geoBota = new THREE.BoxGeometry(0.11, 0.09, 0.24);
    parte(geoBota, matBota, -0.10, 0.045, 0.03);
    parte(geoBota, matBota, 0.10, 0.045, 0.03);

    // Pernas inferiores (0.09 -> 0.49 m)
    const geoCanela = new THREE.CylinderGeometry(0.055, 0.048, 0.40, 8);
    parte(geoCanela, matCalca, -0.10, 0.29, 0);
    parte(geoCanela, matCalca, 0.10, 0.29, 0);

    // Coxas (0.49 -> 0.89 m)
    const geoCoxa = new THREE.CylinderGeometry(0.072, 0.058, 0.41, 8);
    parte(geoCoxa, matCalca, -0.10, 0.69, 0);
    parte(geoCoxa, matCalca, 0.10, 0.69, 0);

    // Quadril (0.86 -> 1.01 m)
    parte(new THREE.CylinderGeometry(0.145, 0.155, 0.16, 10), matCalca, 0, 0.935, 0);

    // Tronco com ombros mais largos (1.00 -> 1.46 m)
    const tronco = parte(new THREE.CylinderGeometry(0.19, 0.14, 0.46, 10), matCasaco, 0, 1.23, 0);
    tronco.scale.set(1.0, 1.0, 0.62);

    // Ombros arredondados
    const geoOmbro = new THREE.SphereGeometry(0.068, 8, 8);
    parte(geoOmbro, matCasaco, -0.20, 1.41, 0);
    parte(geoOmbro, matCasaco, 0.20, 1.41, 0);

    // Braços e antebraços (descem até ~0.78 m)
    const geoBraco = new THREE.CylinderGeometry(0.048, 0.042, 0.30, 8);
    parte(geoBraco, matCasaco, -0.22, 1.24, 0, 0, 0.08);
    parte(geoBraco, matCasaco, 0.22, 1.24, 0, 0, -0.08);

    const geoAntebraco = new THREE.CylinderGeometry(0.040, 0.032, 0.28, 8);
    parte(geoAntebraco, matCasaco, -0.24, 0.97, 0.02, -0.08, 0.04);
    parte(geoAntebraco, matCasaco, 0.24, 0.97, 0.02, -0.08, -0.04);

    // Mãos
    const geoMao = new THREE.SphereGeometry(0.036, 7, 7);
    parte(geoMao, matPele, -0.245, 0.81, 0.03);
    parte(geoMao, matPele, 0.245, 0.81, 0.03);

    // Pescoço (1.46 -> 1.56 m)
    parte(new THREE.CylinderGeometry(0.048, 0.055, 0.11, 8), matPele, 0, 1.51, 0);

    // Cabeça oval (1.55 -> 1.80 m; centro em 1.675, raio vertical 0.125 -> topo exato 1.80 m!)
    const cabeca = parte(new THREE.SphereGeometry(0.11, 10, 10), matPele, 0, 1.675, 0.01);
    cabeca.scale.set(0.88, 1.135, 0.96);

    // Cabelo no topo/trás da cabeça (sem ultrapassar 1.80 m)
    const cabelo = parte(new THREE.SphereGeometry(0.112, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), matCabelo, 0, 1.678, -0.004);
    cabelo.scale.set(0.90, 1.10, 0.98);

    // Anel discreto no chão pra ajudar a ver de longe
    const anel = new THREE.Mesh(
        new THREE.RingGeometry(0.32, 0.42, 20),
        new THREE.MeshBasicMaterial({
            color: ehPrincipal ? 0xffb366 : 0x7cc4ff,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.72,
        })
    );
    anel.rotation.x = -Math.PI / 2;
    anel.position.y = 0.04;
    grupo.add(anel);

    return grupo;
}

/**
 * Gerencia bonecos humanos de 1,80 m e a fita métrica 3D do Forja.
 */
export function criarFerramentasEscala(scene) {
    const grupoBonecos = new THREE.Group();
    scene.add(grupoBonecos);
    const meshesBonecos = [];

    function sincronizarBonecos(mapa) {
        if (!Array.isArray(mapa.bonecos) || mapa.bonecos.length === 0) {
            mapa.bonecos = [{ x: Math.round(mapa.tamanho * 0.5), z: Math.round(mapa.tamanho * 0.5) }];
        }

        // Ajusta quantidade de malhas
        while (meshesBonecos.length < mapa.bonecos.length) {
            const idx = meshesBonecos.length;
            const m = criarModeloHumano(idx === 0);
            grupoBonecos.add(m);
            meshesBonecos.push(m);
        }
        while (meshesBonecos.length > mapa.bonecos.length) {
            const m = meshesBonecos.pop();
            grupoBonecos.remove(m);
        }

        for (let i = 0; i < mapa.bonecos.length; i++) {
            const b = mapa.bonecos[i];
            const y = alturaEm(mapa, b.x, b.z);
            meshesBonecos[i].position.set(b.x, y, b.z);
        }
    }

    function moverBonecoPrincipal(mapa, x, z) {
        if (!Array.isArray(mapa.bonecos) || mapa.bonecos.length === 0) {
            mapa.bonecos = [{ x, z }];
        } else {
            mapa.bonecos[0].x = x;
            mapa.bonecos[0].z = z;
        }
        sincronizarBonecos(mapa);
    }

    function adicionarBoneco(mapa, x, z) {
        if (!Array.isArray(mapa.bonecos)) mapa.bonecos = [];
        if (mapa.bonecos.length >= 25) return false;
        mapa.bonecos.push({ x, z });
        sincronizarBonecos(mapa);
        return true;
    }

    function apagarBonecoProximo(mapa, x, z) {
        if (!Array.isArray(mapa.bonecos) || mapa.bonecos.length <= 1) return false;
        let melhor = -1;
        let melhorDist = Infinity;
        // Índice 0 é o boneco principal (sempre mantido); apaga extras mais próximos
        for (let i = 1; i < mapa.bonecos.length; i++) {
            const d = Math.hypot(mapa.bonecos[i].x - x, mapa.bonecos[i].z - z);
            if (d < melhorDist) {
                melhorDist = d;
                melhor = i;
            }
        }
        if (melhor < 1) return false;
        mapa.bonecos.splice(melhor, 1);
        sincronizarBonecos(mapa);
        return true;
    }

    // ==================== FITA MÉTRICA 3D ====================
    const grupoFita = new THREE.Group();
    scene.add(grupoFita);

    const matPino = new THREE.MeshBasicMaterial({ color: 0xffd166 });
    const geoPino = new THREE.CylinderGeometry(0.18, 0.06, 2.2, 10);
    geoPino.translate(0, 1.1, 0);

    const pinoA = new THREE.Mesh(geoPino, matPino);
    const pinoB = new THREE.Mesh(geoPino, matPino);
    pinoA.visible = false;
    pinoB.visible = false;
    grupoFita.add(pinoA, pinoB);

    const LINHA_PTS = 48;
    const linhaPos = new Float32Array(LINHA_PTS * 3);
    const geoLinha = new THREE.BufferGeometry();
    geoLinha.setAttribute('position', new THREE.BufferAttribute(linhaPos, 3));
    const linhaFita = new THREE.Line(
        geoLinha,
        new THREE.LineBasicMaterial({ color: 0xffe066, depthTest: true })
    );
    linhaFita.frustumCulled = false;
    linhaFita.visible = false;
    grupoFita.add(linhaFita);

    const estadoFita = { p1: null, p2: null };

    function redesenharFita(mapa) {
        if (!estadoFita.p1) {
            pinoA.visible = false;
            pinoB.visible = false;
            linhaFita.visible = false;
            return null;
        }

        estadoFita.p1.y = alturaEm(mapa, estadoFita.p1.x, estadoFita.p1.z);
        pinoA.position.set(estadoFita.p1.x, estadoFita.p1.y, estadoFita.p1.z);
        pinoA.visible = true;

        if (!estadoFita.p2) {
            pinoB.visible = false;
            linhaFita.visible = false;
            return { estado: 'ponto1', p1: estadoFita.p1 };
        }

        estadoFita.p2.y = alturaEm(mapa, estadoFita.p2.x, estadoFita.p2.z);
        pinoB.position.set(estadoFita.p2.x, estadoFita.p2.y, estadoFita.p2.z);
        pinoB.visible = true;

        for (let i = 0; i < LINHA_PTS; i++) {
            const t = i / (LINHA_PTS - 1);
            const lx = estadoFita.p1.x + (estadoFita.p2.x - estadoFita.p1.x) * t;
            const lz = estadoFita.p1.z + (estadoFita.p2.z - estadoFita.p1.z) * t;
            const ly = alturaEm(mapa, lx, lz) + 0.45;
            linhaPos[i * 3] = lx;
            linhaPos[i * 3 + 1] = ly;
            linhaPos[i * 3 + 2] = lz;
        }
        geoLinha.attributes.position.needsUpdate = true;
        linhaFita.visible = true;

        const dx = estadoFita.p2.x - estadoFita.p1.x;
        const dz = estadoFita.p2.z - estadoFita.p1.z;
        const dy = estadoFita.p2.y - estadoFita.p1.y;
        const distHoriz = Math.hypot(dx, dz);
        const distReal = Math.hypot(distHoriz, dy);
        return { estado: 'medido', p1: estadoFita.p1, p2: estadoFita.p2, distHoriz, distReal, diffAltura: dy };
    }

    function marcarPontoFita(mapa, x, z) {
        if (!estadoFita.p1 || estadoFita.p2) {
            estadoFita.p1 = { x, y: alturaEm(mapa, x, z), z };
            estadoFita.p2 = null;
        } else {
            estadoFita.p2 = { x, y: alturaEm(mapa, x, z), z };
        }
        return redesenharFita(mapa);
    }

    function limparFita() {
        estadoFita.p1 = null;
        estadoFita.p2 = null;
        pinoA.visible = false;
        pinoB.visible = false;
        linhaFita.visible = false;
    }

    return {
        sincronizarBonecos,
        moverBonecoPrincipal,
        adicionarBoneco,
        apagarBonecoProximo,
        marcarPontoFita,
        limparFita,
        atualizarFitaAltura: redesenharFita,
    };
}
