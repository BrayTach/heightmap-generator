import * as THREE from 'three';
import { alturaEm } from './mapa.js';

const PITCH_MAX = Math.PI * 0.47; // ~85 graus
const ALTURA_MIN_CHAO = 2.0;      // metros acima do solo
const MULTIPLICADOR_TURBO = 2.4;

/**
 * Controlador da câmera de espectador do Forja.
 */
export function criarCameraEspectador(camera) {
    camera.rotation.order = 'YXZ';

    const estado = {
        yaw: 0,
        pitch: -0.32,
        velocidade: 45,       // metros por segundo
        sensibilidade: 1.0,
        inverterY: false,
    };

    const vetFrente = new THREE.Vector3();
    const vetDireita = new THREE.Vector3();
    const eixoCima = new THREE.Vector3(0, 1, 0);

    function aplicarRotacao() {
        estado.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, estado.pitch));
        camera.rotation.y = estado.yaw;
        camera.rotation.x = estado.pitch;
        camera.rotation.z = 0;
    }

    /** Posiciona a câmera olhando para o centro do mapa. */
    function posicionarInicial(mapa) {
        const cx = mapa.tamanho * 0.5;
        const cz = mapa.tamanho * 0.68;
        const hChao = alturaEm(mapa, cx, cz);
        camera.position.set(cx, hChao + 52, cz);
        estado.yaw = 0;
        estado.pitch = -0.34;
        aplicarRotacao();
    }

    /** Gira a câmera com base em deslocamento angular (toque, mouse ou analógico). */
    function girar(deltaYaw, deltaPitch) {
        const sinalY = estado.inverterY ? -1 : 1;
        estado.yaw -= deltaYaw * estado.sensibilidade;
        estado.pitch -= deltaPitch * estado.sensibilidade * sinalY;
        aplicarRotacao();
    }

    /**
     * Atualiza a posição da câmera respeitando direção do olhar e colisão com o chão.
     * entrada: { frente, lado, cima, acelerar } em [-1, 1]
     */
    function atualizar(dt, entrada, mapa) {
        aplicarRotacao();

        const passo = estado.velocidade * (entrada.acelerar ? MULTIPLICADOR_TURBO : 1) * dt;

        // Move para onde está olhando
        camera.getWorldDirection(vetFrente);
        vetDireita.crossVectors(vetFrente, eixoCima);
        if (vetDireita.lengthSq() > 1e-6) {
            vetDireita.normalize();
        } else {
            vetDireita.set(1, 0, 0);
        }

        if (entrada.frente !== 0) {
            camera.position.addScaledVector(vetFrente, entrada.frente * passo);
        }
        if (entrada.lado !== 0) {
            camera.position.addScaledVector(vetDireita, entrada.lado * passo);
        }
        if (entrada.cima !== 0) {
            camera.position.y += entrada.cima * passo;
        }

        // Mantém dentro de uma margem segura ao redor do mapa
        const margem = 80;
        const maxCoord = mapa.tamanho - 1;
        camera.position.x = Math.max(-margem, Math.min(maxCoord + margem, camera.position.x));
        camera.position.z = Math.max(-margem, Math.min(maxCoord + margem, camera.position.z));

        // Nunca atravessa o chão
        const chao = alturaEm(mapa, camera.position.x, camera.position.z);
        const piso = chao + ALTURA_MIN_CHAO;
        if (camera.position.y < piso) {
            camera.position.y = piso;
        }

        const teto = mapa.maxAltura + 500;
        if (camera.position.y > teto) {
            camera.position.y = teto;
        }
    }

    function obterDirecao(destino) {
        return camera.getWorldDirection(destino);
    }

    return {
        estado,
        posicionarInicial,
        girar,
        atualizar,
        obterDirecao,
    };
}
