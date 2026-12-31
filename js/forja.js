import * as THREE from 'three';
import { criarMapa, redimensionarMapa, acertarTerreno } from './mapa.js';
import { criarExecutor } from './comandos.js';
import { criarCena } from './cena.js';
import { criarCameraEspectador } from './camera.js';
import { criarControles } from './controles.js';

const PINCEIS = [
    { id: 'subir', nome: 'Subir', relativo: false },
    { id: 'descer', nome: 'Descer', relativo: false },
    { id: 'alisar', nome: 'Alisar', relativo: true },
    { id: 'nivelar', nome: 'Nivelar', relativo: true },
    { id: 'penhasco', nome: 'Penhasco', relativo: true },
    { id: 'ondular', nome: 'Ondular', relativo: false },
];

const DICAS_POR_MODO = {
    toque: 'Esquerda: mover · Direita: olhar · Segure Subir/Descer e arraste pra girar',
    controle: 'Analógicos: voar · RT/LT: esculpir · LB/RB: raio · A/X: altura · Menu: opções',
    teclado: 'Clique pra olhar · WASD: voar · Espaço/C: altura · Roda: raio · 1-6: pincel · Tab: menu',
};

// Elementos da interface
const elPalco = document.getElementById('palco3d');
const elInfoPincel = document.getElementById('infoPincel');
const elInfoMira = document.getElementById('infoMira');
const elBarraDicas = document.getElementById('barraDicas');
const elAviso = document.getElementById('aviso');
const elFundoMenu = document.getElementById('fundoMenu');
const elPainelMenu = document.getElementById('painelMenu');
const elCfgVelocidade = document.getElementById('cfgVelocidade');
const elValVelocidade = document.getElementById('valVelocidade');
const elCfgSensibilidade = document.getElementById('cfgSensibilidade');
const elValSensibilidade = document.getElementById('valSensibilidade');
const elCfgInverterY = document.getElementById('cfgInverterY');
const elCfgRaio = document.getElementById('cfgRaio');
const elValRaio = document.getElementById('valRaio');
const elCfgPincel = document.getElementById('cfgPincel');
const elCfgTamanho = document.getElementById('cfgTamanho');
const elCfgTipoBase = document.getElementById('cfgTipoBase');

// Estado da ferramenta (o pincel real entra no Pedido 2)
const ferramenta = {
    indicePincel: 0,
    raio: 20,
    forcaMetros: 5,
    forcaRelativa: 0.5,
};

let menuAberto = false;
let timerAviso = null;
let avisouPincel = false;

function mostrarAviso(texto) {
    elAviso.textContent = texto;
    elAviso.classList.add('visivel');
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => elAviso.classList.remove('visivel'), 2400);
}

function atualizarInfoPincel() {
    const p = PINCEIS[ferramenta.indicePincel];
    const forcaTxt = p.relativo
        ? `Força ${Math.round(ferramenta.forcaRelativa * 100)}%`
        : `Força ${ferramenta.forcaMetros} m`;
    elInfoPincel.textContent = `${p.nome} · ${ferramenta.raio} m · ${forcaTxt}`;
    elCfgRaio.value = String(ferramenta.raio);
    elValRaio.textContent = `${ferramenta.raio} m`;
    elCfgPincel.value = p.id;
}

// Inicialização principal
const mapa = criarMapa(512, -50, 350);
const cena = criarCena(elPalco);
const camEspectador = criarCameraEspectador(cena.camera);
const executar = criarExecutor(mapa, (m) => {
    cena.atualizarTerreno(m);
});

// Expõe para depuração e próximos pedidos
window.forja = { mapa, executar };

// Gera o terreno inicial passando pela função única executar()
executar([{ op: 'base', tipo: 'colinas', semente: 70046 }]);
camEspectador.posicionarInicial(mapa);

function abrirFecharMenu(forcar) {
    menuAberto = typeof forcar === 'boolean' ? forcar : !menuAberto;
    elPainelMenu.classList.toggle('aberto', menuAberto);
    elFundoMenu.classList.toggle('aberto', menuAberto);
    if (menuAberto) controles.liberarMouse();
}

const controles = criarControles({
    canvas3d: cena.renderer.domElement,
    camadaToque: document.getElementById('camadaToque'),
    elAnalogico: document.getElementById('analogico'),
    elPino: document.getElementById('analogicoPino'),
    btnSubir: document.getElementById('btnSubir'),
    btnDescer: document.getElementById('btnDescer'),
    btnCamSubir: document.getElementById('btnCamSubir'),
    btnCamDescer: document.getElementById('btnCamDescer'),
    aoGirar: (dyaw, dpitch) => camEspectador.girar(dyaw, dpitch),
    aoMudarModo: (modo) => {
        document.body.classList.toggle('modo-toque', modo === 'toque');
        elBarraDicas.textContent = DICAS_POR_MODO[modo] || '';
    },
    aoMudarRaio: (delta) => {
        ferramenta.raio = Math.max(2, Math.min(150, ferramenta.raio + delta));
        atualizarInfoPincel();
    },
    aoMudarForca: (direcao) => {
        const p = PINCEIS[ferramenta.indicePincel];
        if (p.relativo) {
            ferramenta.forcaRelativa = Math.max(0.1, Math.min(1, +(ferramenta.forcaRelativa + direcao * 0.1).toFixed(2)));
        } else {
            ferramenta.forcaMetros = Math.max(1, Math.min(40, ferramenta.forcaMetros + direcao));
        }
        atualizarInfoPincel();
    },
    aoTrocarPincel: (dir) => {
        ferramenta.indicePincel = (ferramenta.indicePincel + dir + PINCEIS.length) % PINCEIS.length;
        atualizarInfoPincel();
        mostrarAviso(`Pincel: ${PINCEIS[ferramenta.indicePincel].nome}`);
    },
    aoEscolherPincel: (indice) => {
        ferramenta.indicePincel = indice;
        atualizarInfoPincel();
        mostrarAviso(`Pincel: ${PINCEIS[indice].nome}`);
    },
    aoAlternarMenu: () => abrirFecharMenu(),
    aoCriarMarcador: () => mostrarAviso('Marcadores entram no Pedido 4.'),
    aoDesfazer: () => mostrarAviso('Desfazer entra junto com os pincéis no Pedido 2.'),
    estaMenuAberto: () => menuAberto,
});

// Eventos do menu
document.getElementById('btnMenu').addEventListener('click', () => abrirFecharMenu(true));
document.getElementById('btnFecharMenu').addEventListener('click', () => abrirFecharMenu(false));
elFundoMenu.addEventListener('click', () => abrirFecharMenu(false));

elCfgVelocidade.addEventListener('input', () => {
    camEspectador.estado.velocidade = Number(elCfgVelocidade.value);
    elValVelocidade.textContent = `${elCfgVelocidade.value} m/s`;
});

elCfgSensibilidade.addEventListener('input', () => {
    camEspectador.estado.sensibilidade = Number(elCfgSensibilidade.value);
    elValSensibilidade.textContent = Number(elCfgSensibilidade.value).toFixed(1);
});

elCfgInverterY.addEventListener('change', () => {
    camEspectador.estado.inverterY = elCfgInverterY.checked;
});

elCfgRaio.addEventListener('input', () => {
    ferramenta.raio = Number(elCfgRaio.value);
    atualizarInfoPincel();
});

elCfgPincel.addEventListener('change', () => {
    const idx = PINCEIS.findIndex((p) => p.id === elCfgPincel.value);
    if (idx >= 0) {
        ferramenta.indicePincel = idx;
        atualizarInfoPincel();
    }
});

elCfgTamanho.addEventListener('change', () => {
    const novoTam = Number(elCfgTamanho.value);
    redimensionarMapa(mapa, novoTam);
    const res = executar([{ op: 'base', tipo: elCfgTipoBase.value, semente: mapa.semente }]);
    if (res.ok) {
        camEspectador.posicionarInicial(mapa);
        mostrarAviso(`Mapa ajustado para ${novoTam} × ${novoTam} m.`);
    }
});

elCfgTipoBase.addEventListener('change', () => {
    executar([{ op: 'base', tipo: elCfgTipoBase.value, semente: mapa.semente }]);
});

document.getElementById('btnNovaBase').addEventListener('click', () => {
    const novaSemente = Math.floor(Math.random() * 99999);
    const res = executar([{ op: 'base', tipo: elCfgTipoBase.value, semente: novaSemente }]);
    if (res.ok) mostrarAviso(`Nova base gerada (semente ${novaSemente}).`);
});

atualizarInfoPincel();

// Loop principal a 60 quadros por segundo
const dirMira = new THREE.Vector3();
let tempoAnterior = performance.now();

function quadro(agora) {
    requestAnimationFrame(quadro);

    const dt = Math.min(0.05, (agora - tempoAnterior) / 1000);
    tempoAnterior = agora;

    const entrada = controles.lerQuadro(dt);
    camEspectador.atualizar(dt, entrada, mapa);

    // Encontra o ponto do chão sob a mira central e projeta o círculo
    camEspectador.obterDirecao(dirMira);
    const pontoMira = acertarTerreno(mapa, cena.camera.position, dirMira);
    cena.atualizarAnel(mapa, pontoMira, ferramenta.raio, entrada.acao);

    if (pontoMira) {
        elInfoMira.textContent = `X ${Math.round(pontoMira.x)} · Z ${Math.round(pontoMira.z)} · ${Math.round(pontoMira.y)} m`;
    } else {
        elInfoMira.textContent = 'Mira: céu';
    }

    if (entrada.acao && !avisouPincel) {
        avisouPincel = true;
        mostrarAviso('Controles prontos! A escultura entra no Pedido 2.');
    }

    cena.renderizar();
}

requestAnimationFrame(quadro);
