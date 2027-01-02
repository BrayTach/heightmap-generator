import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { alturaEm, inclinacaoEm } from './mapa.js';
import { calcularBboxPoligono } from './regioes.js';

const MAX_POR_MODELO = 900; // até 2700 pedras em apenas 3 draw calls

/** Cria uma geometria simples e angular de pedra com semente fixa. */
function criarGeometriaPedra(semente, achatarY = 0.72) {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const pos = geo.attributes.position;
    const rng = mulberry32(semente);

    // Agrupa vértices na mesma posição para deformar sem abrir fendas
    const desloc = new Map();
    for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const chave = `${Math.round(vx * 100)},${Math.round(vy * 100)},${Math.round(vz * 100)}`;
        let f = desloc.get(chave);
        if (!f) {
            f = [
                0.78 + rng() * 0.44,
                (0.75 + rng() * 0.42) * achatarY,
                0.78 + rng() * 0.44,
            ];
            desloc.set(chave, f);
        }
        pos.setXYZ(i, vx * f[0], vy * f[1], vz * f[2]);
    }

    geo.computeVertexNormals();
    return geo;
}

/**
 * Gerenciador de pedras soltas por instâncias (3 modelos simples).
 * Determinístico: só depende da semente e das regras de cada região (não salva pedra por pedra).
 */
export function criarGerenciadorPedras(scene) {
    const material = new THREE.MeshLambertMaterial({
        color: 0xffffff,
        flatShading: true,
    });

    const geometrias = [
        criarGeometriaPedra(101, 0.70),
        criarGeometriaPedra(202, 0.58),
        criarGeometriaPedra(303, 0.82),
    ];

    const malhas = geometrias.map((geo) => {
        const mesh = new THREE.InstancedMesh(geo, material, MAX_POR_MODELO);
        mesh.count = 0;
        mesh.frustumCulled = false;
        scene.add(mesh);
        return mesh;
    });

    const dummy = new THREE.Object3D();
    const corTemp = new THREE.Color();

    function limpar() {
        for (let i = 0; i < malhas.length; i++) {
            malhas[i].count = 0;
            malhas[i].instanceMatrix.needsUpdate = true;
        }
    }

    function adicionarPedra(contadores, x, z, raio, mapa, rng) {
        const h = alturaEm(mapa, x, z);
        if (mapa.mar.ativo && h < mapa.mar.nivel - 0.35) return false;

        const tipo = Math.floor(rng() * malhas.length);
        const idx = contadores[tipo];
        if (idx >= MAX_POR_MODELO) return false;

        const sx = raio * (0.82 + rng() * 0.46);
        const sy = raio * (0.58 + rng() * 0.46);
        const sz = raio * (0.82 + rng() * 0.46);

        // Um pouco enterrada no chão para nunca flutuar em encostas
        dummy.position.set(x, h - sy * 0.34, z);
        dummy.rotation.set(
            (rng() - 0.5) * 0.55,
            rng() * Math.PI * 2,
            (rng() - 0.5) * 0.55
        );
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();

        malhas[tipo].setMatrixAt(idx, dummy.matrix);

        // Tom natural frio de rocha (basalto / granito com variação sutil)
        const v = 0.34 + rng() * 0.22;
        const quente = (rng() - 0.5) * 0.04;
        corTemp.setRGB(v + quente, v + 0.01, v + 0.03 - quente);
        malhas[tipo].setColorAt(idx, corTemp);

        contadores[tipo] = idx + 1;
        return true;
    }

    /** Reconstrói as instâncias de pedras a partir das regras das regiões. */
    function atualizar(mapa) {
        const contadores = [0, 0, 0];
        const tam = mapa.tamanho;
        const max = tam - 1;

        if (!mapa.regioes || mapa.regioes.length === 0) {
            // Mapa plano fica sem pedras; estilo global solto coloca poucos grupos leves
            if (mapa.tipoBase === 'plano') {
                limpar();
                return;
            }
            espalharGrupos(
                mapa,
                { x0: 8, z0: 8, x1: max - 8, z1: max - 8 },
                null,
                10,
                mapa.sementeEstilo + 55,
                contadores
            );
        } else {
            for (let r = 0; r < mapa.regioes.length; r++) {
                const reg = mapa.regioes[r];
                const nivelRochas = reg.rochas ?? 10;
                if (nivelRochas <= 0.5) continue;

                const pesoArr = mapa.pesosRegioes[reg.codigo];
                if (!pesoArr) continue;

                const bbox = calcularBboxPoligono(reg.area, (reg.transicao || 80) * 0.5, tam);
                const sem = ((mapa.sementeEstilo | 0) * 17 + (reg.semente | 0) * 3571 + r * 911) | 0;
                espalharGrupos(mapa, bbox, pesoArr, nivelRochas, sem, contadores);
            }
        }

        for (let i = 0; i < malhas.length; i++) {
            malhas[i].count = contadores[i];
            malhas[i].instanceMatrix.needsUpdate = true;
            if (malhas[i].instanceColor) malhas[i].instanceColor.needsUpdate = true;
        }
    }

    function espalharGrupos(mapa, bbox, pesoArr, nivelRochas, semente, contadores) {
        const tam = mapa.tamanho;
        const rng = mulberry32(semente);
        const w = Math.max(1, bbox.x1 - bbox.x0);
        const h = Math.max(1, bbox.z1 - bbox.z0);
        const areaFrac = (w * h) / (512 * 512);

        // Densidade proporcional à área e ao controle Rochas (0..20)
        const fator = Math.pow(nivelRochas / 10, 1.35);
        const numGrupos = Math.min(260, Math.max(4, Math.round(75 * areaFrac * fator)));
        const escalaTamanho = 0.65 + (nivelRochas / 20) * 0.75;

        for (let g = 0; g < numGrupos; g++) {
            const cx = bbox.x0 + rng() * w;
            const cz = bbox.z0 + rng() * h;
            const ix = Math.max(0, Math.min(tam - 1, Math.round(cx)));
            const iz = Math.max(0, Math.min(tam - 1, Math.round(cz)));
            const idx = iz * tam + ix;

            if (pesoArr && pesoArr[idx] < 64) continue;

            // Mais chance de pedras em afloramentos, encostas e pé de morro (sedimento)
            const ny = inclinacaoEm(mapa, ix, iz);
            const rochaLocal = mapa.rochaMapa[idx] / 255;
            const sedLocal = mapa.sedimento[idx];
            const chance = Math.min(1, 0.22 + rochaLocal * 0.75 + sedLocal * 0.65 + (1 - ny) * 0.9);
            if (rng() > chance) continue;

            // Grupo natural: 1 pedra principal + 2 a 6 pedras menores ao redor
            const tamPrincipal = (0.55 + rng() * 1.15) * escalaTamanho;
            adicionarPedra(contadores, cx, cz, Math.min(2.6, tamPrincipal), mapa, rng);

            const extras = 1 + Math.floor(rng() * (2 + nivelRochas * 0.22));
            for (let k = 0; k < extras; k++) {
                const ang = rng() * Math.PI * 2;
                const dist = tamPrincipal * 0.9 + rng() * (3.5 + tamPrincipal * 2.2);
                const px = cx + Math.cos(ang) * dist;
                const pz = cz + Math.sin(ang) * dist;
                if (px < 1 || px >= tam - 1 || pz < 1 || pz >= tam - 1) continue;
                const pIdx = Math.round(pz) * tam + Math.round(px);
                if (pesoArr && pesoArr[pIdx] < 40) continue;

                // Pedras menores (0.28 m a 0.95 m) fazem sentido do lado do boneco de 1,80 m
                const rMenor = Math.max(0.24, tamPrincipal * (0.25 + rng() * 0.5));
                adicionarPedra(contadores, px, pz, rMenor, mapa, rng);
            }
        }
    }

    function definirVisivel(visivel) {
        for (let i = 0; i < malhas.length; i++) {
            malhas[i].visible = visivel;
        }
    }

    return { atualizar, limpar, definirVisivel };
}
