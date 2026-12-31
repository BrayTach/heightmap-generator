import * as THREE from 'three';
import { criarMapa, redimensionarMapa, acertarTerreno } from './mapa.js';
import { criarExecutor } from './comandos.js';
import { criarCena } from './cena.js';
import { criarCameraEspectador } from './camera.js';
import { criarControles } from './controles.js';
import { criarHistorico } from './historico.js';

const VERSAO = window.FORJA_VERSAO || 'v0.2.0';
const registrarAcao = (txt) => { if (window.__forjaAcao) window.__forjaAcao(txt); };

const PINCEIS = [
    { id: 'subir', nome: 'Subir', relativo: false, icone: '+' },
    { id: 'descer', nome: 'Descer', relativo: false, icone: '−' },
    { id: 'alisar', nome: 'Alisar', relativo: true, icone: '≈' },
    { id: 'nivelar', nome: 'Nivelar', relativo: true, icone: '═' },
    { id: 'penhasco', nome: 'Penhasco', relativo: true, icone: '▟' },
    { id: 'ondular', nome: 'Ondular', relativo: false, icone: '∿' },
];

const DICAS_POR_MODO = {
    toque: 'Esquerda: voar · Direita: olhar · Toque no pincel acima pra trocar · Segure pra esculpir',
    controle: 'Analógicos: voar · RT/LT: esculpir · LB/RB: raio · Setas: pincel/força · R3: desfazer',
    teclado: 'Clique pra olhar · WASD: voar · LMB/RMB: esculpir · Roda: raio · 1-6: pincel · Ctrl+Z: desfazer',
};

// Elementos da interface
const elPalco = document.getElementById('palco3d');
const elInfoPincel = document.getElementById('infoPincel');
const elInfoMira = document.getElementById('infoMira');
const elInfoFps = document.getElementById('infoFps');
const elBarraDicas = document.getElementById('barraDicas');
const elBarraRapida = document.getElementById('barraPinceisRapida');
const elAviso = document.getElementById('aviso');
const elFundoMenu = document.getElementById('fundoMenu');
const elPainelMenu = document.getElementById('painelMenu');
const elVersaoMenu = document.getElementById('versaoMenu');
const elCfgVelocidade = document.getElementById('cfgVelocidade');
const elValVelocidade = document.getElementById('valVelocidade');
const elCfgSensibilidade = document.getElementById('cfgSensibilidade');
const elValSensibilidade = document.getElementById('valSensibilidade');
const elCfgInverterY = document.getElementById('cfgInverterY');
const elCfgFps = document.getElementById('cfgFps');
const elCfgRaio = document.getElementById('cfgRaio');
const elValRaio = document.getElementById('valRaio');
const elCfgForca = document.getElementById('cfgForca');
const elValForca = document.getElementById('valForca');
const elCfgBorda = document.getElementById('cfgBorda');
const elValBorda = document.getElementById('valBorda');
const elCfgPincel = document.getElementById('cfgPincel');
const elCfgTamanho = document.getElementById('cfgTamanho');
const elCfgTipoBase = document.getElementById('cfgTipoBase');
const elBtnDesfazer = document.getElementById('btnDesfazer');
const elBtnRefazer = document.getElementById('btnRefazer');
const elBtnMenuDesfazer = document.getElementById('btnMenuDesfazer');
const elBtnMenuRefazer = document.getElementById('btnMenuRefazer');
const elIconePrim = document.getElementById('iconeAcaoPrimaria');
const elTextoPrim = document.getElementById('textoAcaoPrimaria');
const elIconeSec = document.getElementById('iconeAcaoSecundaria');
const elTextoSec = document.getElementById('textoAcaoSecundaria');
const botoesRapidos = Array.from(elBarraRapida.querySelectorAll('[data-pincel]'));

if (elVersaoMenu) elVersaoMenu.textContent = VERSAO;

const ferramenta = {
    indicePincel: 0,
    raio: 20,
    forcaMetros: 5,
    forcaRelativa: 0.5,
    borda: 0.5,
};

let menuAberto = false;
let barraRapidaAberta = false;
let mostrarFps = false;
let timerAviso = null;

function mostrarAviso(texto) {
    elAviso.textContent = texto;
    elAviso.classList.add('visivel');
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => elAviso.classList.remove('visivel'), 2200);
}

// Inicialização principal
const mapa = criarMapa(512, -50, 350);
const historico = criarHistorico(40);
const cena = criarCena(elPalco);
const camEspectador = criarCameraEspectador(cena.camera);
const executar = criarExecutor(mapa, (m, alteracao) => {
    cena.atualizarTerreno(m, alteracao);
}, historico);

window.forja = { versao: VERSAO, mapa, executar, historico };
registrarAcao(`Iniciou Forja ${VERSAO}`);

function atualizarBotoesHistorico() {
    const podeDesf = historico.podeDesfazer();
    const podeRef = historico.podeRefazer();
    elBtnDesfazer.disabled = !podeDesf;
    elBtnRefazer.disabled = !podeRef;
    elBtnMenuDesfazer.disabled = !podeDesf;
    elBtnMenuRefazer.disabled = !podeRef;
}

function atualizarInfoPincel() {
    const p = PINCEIS[ferramenta.indicePincel];
    const forcaTxt = p.relativo
        ? `${Math.round(ferramenta.forcaRelativa * 100)}%`
        : `${ferramenta.forcaMetros} m`;

    elInfoPincel.textContent = `${p.nome} · ${ferramenta.raio} m · ${forcaTxt}`;
    elCfgRaio.value = String(ferramenta.raio);
    elValRaio.textContent = `${ferramenta.raio} m`;
    elCfgPincel.value = p.id;

    if (p.relativo) {
        elCfgForca.min = '5';
        elCfgForca.max = '100';
        elCfgForca.step = '5';
        const pct = Math.round(ferramenta.forcaRelativa * 100);
        elCfgForca.value = String(pct);
        elValForca.textContent = `${pct}%`;
    } else {
        elCfgForca.min = '1';
        elCfgForca.max = '50';
        elCfgForca.step = '1';
        elCfgForca.value = String(ferramenta.forcaMetros);
        elValForca.textContent = `${ferramenta.forcaMetros} m`;
    }

    const bordaPct = Math.round(ferramenta.borda * 100);
    elCfgBorda.value = String(bordaPct);
    elValBorda.textContent = `${bordaPct}%`;

    // Atualiza texto dos botões de toque conforme o pincel escolhido
    elIconePrim.textContent = p.icone;
    elTextoPrim.textContent = p.nome;
    if (p.id === 'descer') {
        elIconeSec.textContent = '+';
        elTextoSec.textContent = 'Subir';
    } else if (p.id === 'ondular') {
        elIconeSec.textContent = '∿';
        elTextoSec.textContent = 'Inverter';
    } else {
        elIconeSec.textContent = '−';
        elTextoSec.textContent = 'Descer';
    }

    for (const btn of botoesRapidos) {
        btn.classList.toggle('ativo', btn.dataset.pincel === p.id);
    }
}

// Estado da pincelada contínua (apertar -> arrastar -> soltar = 1 passo no desfazer)
const pincelada = {
    ativa: false,
    ultimoX: 0,
    ultimoZ: 0,
    alturaNivelar: 0,
};

function encerrarPincelada() {
    if (!pincelada.ativa) return;
    pincelada.ativa = false;
    historico.finalizarPasso(mapa);
    atualizarBotoesHistorico();
}

function executarDesfazer() {
    encerrarPincelada();
    const res = historico.desfazer(mapa);
    if (!res) {
        mostrarAviso('Nada para desfazer.');
        return;
    }
    cena.atualizarTerreno(mapa, { tipo: 'parcial', area: res.area });
    atualizarBotoesHistorico();
    registrarAcao(`Desfez: ${res.descricao}`);
    mostrarAviso(`Desfeito (${historico.totalDesfazer()} restantes)`);
}

function executarRefazer() {
    encerrarPincelada();
    const res = historico.refazer(mapa);
    if (!res) {
        mostrarAviso('Nada para refazer.');
        return;
    }
    cena.atualizarTerreno(mapa, { tipo: 'parcial', area: res.area });
    atualizarBotoesHistorico();
    registrarAcao(`Refez: ${res.descricao}`);
    mostrarAviso(`Refeito (${historico.totalRefazer()} restantes)`);
}

function abrirFecharMenu(forcar) {
    menuAberto = typeof forcar === 'boolean' ? forcar : !menuAberto;
    elPainelMenu.classList.toggle('aberto', menuAberto);
    elFundoMenu.classList.toggle('aberto', menuAberto);
    if (menuAberto) {
        encerrarPincelada();
        barraRapidaAberta = false;
        elBarraRapida.classList.remove('aberta');
        controles.liberarMouse();
    }
}

function definirPincelPorIndice(indice, anunciar = false) {
    encerrarPincelada();
    ferramenta.indicePincel = (indice + PINCEIS.length) % PINCEIS.length;
    atualizarInfoPincel();
    const nome = PINCEIS[ferramenta.indicePincel].nome;
    registrarAcao(`Escolheu pincel ${nome}`);
    if (anunciar) mostrarAviso(`Pincel: ${nome}`);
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
            ferramenta.forcaRelativa = Math.max(0.05, Math.min(1, +(ferramenta.forcaRelativa + direcao * 0.05).toFixed(2)));
        } else {
            ferramenta.forcaMetros = Math.max(1, Math.min(50, ferramenta.forcaMetros + direcao));
        }
        atualizarInfoPincel();
    },
    aoTrocarPincel: (dir) => definirPincelPorIndice(ferramenta.indicePincel + dir, true),
    aoEscolherPincel: (indice) => definirPincelPorIndice(indice, true),
    aoAlternarMenu: () => abrirFecharMenu(),
    aoCriarMarcador: () => mostrarAviso('Marcadores entram nos próximos blocos.'),
    aoDesfazer: executarDesfazer,
    aoRefazer: executarRefazer,
    estaMenuAberto: () => menuAberto,
});

// Eventos da barra superior e seletor rápido de pincéis
elInfoPincel.addEventListener('click', () => {
    barraRapidaAberta = !barraRapidaAberta;
    elBarraRapida.classList.toggle('aberta', barraRapidaAberta);
});

for (const btn of botoesRapidos) {
    btn.addEventListener('click', () => {
        const idx = PINCEIS.findIndex((p) => p.id === btn.dataset.pincel);
        if (idx >= 0) definirPincelPorIndice(idx, true);
        barraRapidaAberta = false;
        elBarraRapida.classList.remove('aberta');
    });
}

elBtnDesfazer.addEventListener('click', executarDesfazer);
elBtnRefazer.addEventListener('click', executarRefazer);
elBtnMenuDesfazer.addEventListener('click', executarDesfazer);
elBtnMenuRefazer.addEventListener('click', executarRefazer);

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

function aplicarEstadoFps(ativo) {
    mostrarFps = ativo;
    elCfgFps.checked = ativo;
    elInfoFps.classList.toggle('visivel', ativo);
    try { localStorage.setItem('forja_fps', ativo ? '1' : '0'); } catch (_) {}
}

elCfgFps.addEventListener('change', () => {
    aplicarEstadoFps(elCfgFps.checked);
    registrarAcao(elCfgFps.checked ? 'Ligou contador de FPS' : 'Desligou contador de FPS');
});

try {
    if (localStorage.getItem('forja_fps') === '1') aplicarEstadoFps(true);
} catch (_) {}

elCfgRaio.addEventListener('input', () => {
    ferramenta.raio = Number(elCfgRaio.value);
    atualizarInfoPincel();
});

elCfgForca.addEventListener('input', () => {
    const p = PINCEIS[ferramenta.indicePincel];
    if (p.relativo) {
        ferramenta.forcaRelativa = Number(elCfgForca.value) / 100;
    } else {
        ferramenta.forcaMetros = Number(elCfgForca.value);
    }
    atualizarInfoPincel();
});

elCfgBorda.addEventListener('input', () => {
    ferramenta.borda = Number(elCfgBorda.value) / 100;
    atualizarInfoPincel();
});

elCfgPincel.addEventListener('change', () => {
    const idx = PINCEIS.findIndex((p) => p.id === elCfgPincel.value);
    if (idx >= 0) definirPincelPorIndice(idx, false);
});

elCfgTamanho.addEventListener('change', () => {
    encerrarPincelada();
    const novoTam = Number(elCfgTamanho.value);
    redimensionarMapa(mapa, novoTam);
    historico.limpar();
    atualizarBotoesHistorico();
    const res = executar([{ op: 'base', tipo: elCfgTipoBase.value, semente: mapa.semente }]);
    if (res.ok) {
        camEspectador.posicionarInicial(mapa);
        registrarAcao(`Mudou mapa para ${novoTam}x${novoTam}`);
        mostrarAviso(`Mapa ajustado para ${novoTam} × ${novoTam} m.`);
    }
});

elCfgTipoBase.addEventListener('change', () => {
    encerrarPincelada();
    executar([{ op: 'base', tipo: elCfgTipoBase.value, semente: mapa.semente }]);
    registrarAcao(`Trocou base para ${elCfgTipoBase.value}`);
});

document.getElementById('btnNovaBase').addEventListener('click', () => {
    encerrarPincelada();
    const novaSemente = Math.floor(Math.random() * 99999);
    const res = executar([{ op: 'base', tipo: elCfgTipoBase.value, semente: novaSemente }]);
    if (res.ok) {
        registrarAcao(`Gerou nova base (${novaSemente})`);
        mostrarAviso(`Nova base gerada (semente ${novaSemente}).`);
    }
});

// Gera o terreno inicial passando pela função única executar()
executar([{ op: 'base', tipo: 'colinas', semente: 70046 }]);
camEspectador.posicionarInicial(mapa);
atualizarInfoPincel();
atualizarBotoesHistorico();

/** Resolve qual modo de pincel executar conforme a ferramenta ativa e o botão pressionado. */
function resolverModoEfetivo(pincelAtual, acaoEntrada) {
    if (acaoEntrada === 'descer') {
        if (pincelAtual.id === 'descer') return 'subir';
        if (pincelAtual.id === 'ondular') return 'ondular';
        return 'descer';
    }
    return pincelAtual.id;
}

/** Calcula a força por quadro para esculpir de forma suave e independente da taxa de FPS. */
function calcularForcaQuadro(modo, intensidade, dt) {
    switch (modo) {
        case 'subir':
        case 'descer':
            return Math.max(0.01, Math.min(200, ferramenta.forcaMetros * intensidade * dt * 1.8));
        case 'ondular':
            return Math.max(0.01, Math.min(200, ferramenta.forcaMetros * intensidade * dt * 1.3));
        case 'alisar':
            return Math.max(0.01, Math.min(1, ferramenta.forcaRelativa * intensidade * Math.min(1, dt * 14)));
        case 'nivelar':
            return Math.max(0.01, Math.min(1, ferramenta.forcaRelativa * intensidade * Math.min(1, dt * 10)));
        case 'penhasco':
            return Math.max(0.01, Math.min(1, ferramenta.forcaRelativa * intensidade * Math.min(1, dt * 9)));
        default:
            return 0.1;
    }
}

// Loop principal
const dirMira = new THREE.Vector3();
let tempoAnterior = performance.now();
let fpsQuadros = 0;
let fpsAcumulado = 0;

function quadro(agora) {
    requestAnimationFrame(quadro);

    const dtReal = (agora - tempoAnterior) / 1000;
    const dt = Math.min(0.05, Math.max(0.001, dtReal));
    tempoAnterior = agora;

    if (mostrarFps) {
        fpsQuadros++;
        fpsAcumulado += dtReal;
        if (fpsAcumulado >= 0.3) {
            elInfoFps.textContent = `${Math.round(fpsQuadros / fpsAcumulado)} FPS`;
            fpsQuadros = 0;
            fpsAcumulado = 0;
        }
    }

    const entrada = controles.lerQuadro(dt);
    camEspectador.atualizar(dt, entrada, mapa);

    camEspectador.obterDirecao(dirMira);
    const pontoMira = acertarTerreno(mapa, cena.camera.position, dirMira);

    const pincelAtual = PINCEIS[ferramenta.indicePincel];
    let corAnel = null;

    if (entrada.acao && pontoMira && !menuAberto) {
        const modoEfetivo = resolverModoEfetivo(pincelAtual, entrada.acao);
        corAnel = modoEfetivo;

        if (!pincelada.ativa) {
            pincelada.ativa = true;
            pincelada.ultimoX = pontoMira.x;
            pincelada.ultimoZ = pontoMira.z;
            pincelada.alturaNivelar = pontoMira.y;
            historico.iniciarPasso(mapa, `Pincel: ${modoEfetivo}`);
            registrarAcao(`Esculpiu com ${modoEfetivo} (${ferramenta.raio}m)`);
        }

        const dx = pontoMira.x - pincelada.ultimoX;
        const dz = pontoMira.z - pincelada.ultimoZ;
        const pontos = (dx * dx + dz * dz > 0.06)
            ? [[pincelada.ultimoX, pincelada.ultimoZ], [pontoMira.x, pontoMira.z]]
            : [[pontoMira.x, pontoMira.z]];

        const cmd = {
            op: 'pincel',
            modo: modoEfetivo,
            pontos,
            raio: ferramenta.raio,
            forca: calcularForcaQuadro(modoEfetivo, entrada.intensidade, dt),
            borda: ferramenta.borda,
        };
        if (modoEfetivo === 'nivelar') cmd.alturaAlvo = pincelada.alturaNivelar;
        if (modoEfetivo === 'ondular' && entrada.acao === 'descer') cmd.inverso = true;

        executar([cmd]);

        pincelada.ultimoX = pontoMira.x;
        pincelada.ultimoZ = pontoMira.z;
    } else if (!entrada.acao && pincelada.ativa) {
        encerrarPincelada();
    }

    cena.atualizarAnel(mapa, pontoMira, ferramenta.raio, corAnel);

    if (pontoMira) {
        elInfoMira.textContent = `X ${Math.round(pontoMira.x)} · Z ${Math.round(pontoMira.z)} · ${Math.round(pontoMira.y)} m`;
    } else {
        elInfoMira.textContent = 'Mira: céu';
    }

    cena.renderizar(mapa);
}

window.__forjaIniciou = true;
requestAnimationFrame(quadro);
