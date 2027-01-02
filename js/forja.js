import * as THREE from 'three';
import {
    criarMapa,
    redimensionarMapa,
    recalcularFinal,
    recomputarTonsMapa,
    regiaoEm,
    acertarTerreno,
} from './mapa.js';
import { calcularPesosRegioes } from './regioes.js';
import { criarExecutor } from './comandos.js';
import { criarCena } from './cena.js';
import { criarCameraEspectador } from './camera.js';
import { criarControles } from './controles.js';
import { criarHistorico } from './historico.js';
import { criarSalvamento } from './salvar.js';
import { criarPainelTerreno } from './painelTerreno.js';

const VERSAO = window.FORJA_VERSAO || 'v0.3.0';
const registrarAcao = (txt) => { if (window.__forjaAcao) window.__forjaAcao(txt); };

const PINCEIS = [
    { id: 'subir', nome: 'Subir', relativo: false, icone: '+' },
    { id: 'descer', nome: 'Descer', relativo: false, icone: '−' },
    { id: 'alisar', nome: 'Alisar', relativo: true, icone: '≈' },
    { id: 'nivelar', nome: 'Nivelar', relativo: true, icone: '═' },
    { id: 'penhasco', nome: 'Penhasco', relativo: true, icone: '▟' },
    { id: 'ondular', nome: 'Ondular', relativo: false, icone: '∿' },
    { id: 'neve', nome: 'Neve', relativo: true, icone: '❄' },
];

const DICAS_POR_MODO = {
    toque: 'Esquerda: voar · Direita: olhar · Regiões/Mundo embaixo · Toque no pincel acima',
    controle: 'Analógicos: voar · RT/LT: esculpir · LB/RB: raio · Setas: pincel/força · R3: desfazer',
    teclado: 'Clique pra olhar · WASD: voar · LMB/RMB: esculpir · Roda: raio · 1-6: pincel · Ctrl+Z: desfazer',
};

// Elementos principais
const elPalco = document.getElementById('palco3d');
const elInfoPincel = document.getElementById('infoPincel');
const elInfoMira = document.getElementById('infoMira');
const elInfoFps = document.getElementById('infoFps');
const elChipRegiao = document.getElementById('chipRegiaoMira');
const elStatusWorker = document.getElementById('statusWorker');
const elBarraFita = document.getElementById('barraFita');
const elTextoFita = document.getElementById('textoFita');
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
    forcaRelativa: 0.6,
    borda: 0.5,
};

let menuAberto = false;
let barraRapidaAberta = false;
let mostrarFps = false;
let modoFitaAtivo = false;
let ultimoPontoMira = null;
let codigoRegiaoMira = null;
let timerAviso = null;

function mostrarAviso(texto) {
    elAviso.textContent = texto;
    elAviso.classList.add('visivel');
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => elAviso.classList.remove('visivel'), 2300);
}

// Estado principal (começa plano até carregar salvo ou escolher regiões/estilo)
const mapa = criarMapa(512, -50, 350);
const historico = criarHistorico(40);
const cena = criarCena(elPalco);
const camEspectador = criarCameraEspectador(cena.camera);
const salvamento = criarSalvamento();

function obterEstadoCamera() {
    return {
        x: cena.camera.position.x,
        y: cena.camera.position.y,
        z: cena.camera.position.z,
        yaw: camEspectador.estado.yaw,
        pitch: camEspectador.estado.pitch,
    };
}

function agendarSave() {
    salvamento.agendar(mapa, obterEstadoCamera, 2200);
}

// ==================== WEB WORKER DE TERRENO E EROSÃO ====================
const worker = new Worker('./js/workerTerreno.js?v=0.3.0', { type: 'module' });
let workerJobId = 0;
let workerJobAtivo = 0;

function mostrarOcupado(ativo, texto = 'Gerando terreno...') {
    elStatusWorker.textContent = texto;
    elStatusWorker.classList.toggle('visivel', ativo);
}

function solicitarWorker(pedido) {
    workerJobId++;
    const id = workerJobId;
    workerJobAtivo = id;

    if (pedido.tipo === 'gerar_regioes') {
        mostrarOcupado(true, 'Gerando regiões...');
        worker.postMessage({
            tipo: 'gerar_regioes',
            id,
            tamanho: mapa.tamanho,
            minAltura: mapa.minAltura,
            maxAltura: mapa.maxAltura,
            estilo: mapa.estilo,
            sementeEstilo: mapa.sementeEstilo,
            mar: { ...mapa.mar },
            regioes: mapa.regioes.map((r) => ({ ...r, area: r.area.map((p) => [p[0], p[1]]) })),
            codigoAlvo: pedido.codigoAlvo || null,
        });
    } else if (pedido.tipo === 'estilo_global') {
        mostrarOcupado(true, 'Gerando estilo...');
        worker.postMessage({
            tipo: 'estilo_global',
            id,
            tamanho: mapa.tamanho,
            minAltura: mapa.minAltura,
            maxAltura: mapa.maxAltura,
            estilo: mapa.estilo,
            sementeEstilo: mapa.sementeEstilo,
            mar: { ...mapa.mar },
        });
    } else if (pedido.tipo === 'erosao_escultura') {
        mostrarOcupado(true, 'Aplicando erosão...');
        const copiaFinal = new Float32Array(mapa.final);
        worker.postMessage({
            tipo: 'erosao_escultura',
            id,
            tamanho: mapa.tamanho,
            minAltura: mapa.minAltura,
            maxAltura: mapa.maxAltura,
            final: copiaFinal,
            modo: pedido.modo,
            forca: pedido.forca,
            area: pedido.area || null,
            semente: (mapa.sementeEstilo + id * 17) | 0,
        }, [copiaFinal.buffer]);
    }
}

worker.onmessage = (ev) => {
    const res = ev.data;
    if (!res.ok) {
        mostrarOcupado(false);
        mostrarAviso(`Erro ao gerar: ${res.erro || 'falha no worker'}`);
        return;
    }
    if (res.tipo === 'cache_limpo') return;
    if (res.id < workerJobAtivo) return;

    mostrarOcupado(false);

    if (res.tipo === 'parcial') {
        const a = res.area;
        const rw = a.x1 - a.x0 + 1;
        const tam = mapa.tamanho;
        for (let z = a.z0; z <= a.z1; z++) {
            const dst = z * tam + a.x0;
            const src = (z - a.z0) * rw;
            mapa.base.set(res.baseRecorte.subarray(src, src + rw), dst);
            mapa.sedimento.set(res.sedimentoRecorte.subarray(src, src + rw), dst);
            mapa.rochaMapa.set(res.rochaRecorte.subarray(src, src + rw), dst);
        }
        recalcularFinal(mapa, a);
        recomputarTonsMapa(mapa, a);
        cena.atualizarTerreno(mapa, { tipo: 'parcial', area: a });
        cena.atualizarPedras(mapa);
        painelTerreno.atualizarInterface();
        agendarSave();
    } else if (res.tipo === 'total') {
        mapa.base.set(res.base);
        mapa.sedimento.set(res.sedimento);
        mapa.rochaMapa.set(res.rochaMapa);
        mapa.pesosRegioes = res.pesosRegioes || {};
        mapa.tipoBase = mapa.regioes.length > 0 ? 'regioes' : mapa.estilo;
        recalcularFinal(mapa);
        recomputarTonsMapa(mapa);
        cena.atualizarTerreno(mapa, { tipo: 'total' });
        cena.atualizarPedras(mapa);
        painelTerreno.atualizarInterface();
        agendarSave();
    } else if (res.tipo === 'erosao_delta') {
        const a = res.area;
        historico.iniciarPasso(mapa, 'Erosão');
        historico.registrarArea(mapa, a.x0, a.z0, a.x1, a.z1);
        const tam = mapa.tamanho;
        for (let z = a.z0; z <= a.z1; z++) {
            const lin = z * tam;
            for (let x = a.x0; x <= a.x1; x++) {
                const i = lin + x;
                mapa.escultura[i] += res.delta[i];
                mapa.sedimento[i] = Math.min(1, mapa.sedimento[i] + res.sedimentoExtra[i]);
            }
        }
        recalcularFinal(mapa, a);
        historico.finalizarPasso(mapa);
        atualizarBotoesHistorico();
        cena.atualizarTerreno(mapa, { tipo: 'parcial', area: a });
        cena.atualizarPedras(mapa);
        agendarSave();
        mostrarAviso('Erosão aplicada na escultura.');
    }
};

// Executor único de comandos JSON
const executar = criarExecutor(
    mapa,
    (m, alteracao) => {
        cena.atualizarTerreno(m, alteracao);
        if (alteracao && alteracao.marMudou) cena.atualizarPedras(m);
        agendarSave();
    },
    historico,
    solicitarWorker
);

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
    elInfoPincel.textContent = `${p.nome} · ${ferramenta.raio} m`;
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

    elIconePrim.textContent = p.icone;
    elTextoPrim.textContent = p.nome;
    if (p.id === 'descer') {
        elIconeSec.textContent = '+';
        elTextoSec.textContent = 'Subir';
    } else if (p.id === 'ondular') {
        elIconeSec.textContent = '∿';
        elTextoSec.textContent = 'Inverter';
    } else if (p.id === 'neve') {
        elIconeSec.textContent = '✕';
        elTextoSec.textContent = 'Limpar';
    } else {
        elIconeSec.textContent = '−';
        elTextoSec.textContent = 'Descer';
    }

    for (const btn of botoesRapidos) {
        btn.classList.toggle('ativo', btn.dataset.pincel === p.id);
    }
}

// Estado da pincelada contínua
const pincelada = { ativa: false, ultimoX: 0, ultimoZ: 0, alturaNivelar: 0 };

function encerrarPincelada() {
    if (!pincelada.ativa) return;
    pincelada.ativa = false;
    historico.finalizarPasso(mapa);
    atualizarBotoesHistorico();
    agendarSave();
}

function executarDesfazer() {
    encerrarPincelada();
    const res = historico.desfazer(mapa);
    if (!res) { mostrarAviso('Nada para desfazer.'); return; }
    cena.atualizarTerreno(mapa, { tipo: 'parcial', area: res.area });
    atualizarBotoesHistorico();
    agendarSave();
    mostrarAviso(`Desfeito (${historico.totalDesfazer()} restantes)`);
}

function executarRefazer() {
    encerrarPincelada();
    const res = historico.refazer(mapa);
    if (!res) { mostrarAviso('Nada para refazer.'); return; }
    cena.atualizarTerreno(mapa, { tipo: 'parcial', area: res.area });
    atualizarBotoesHistorico();
    agendarSave();
    mostrarAviso(`Refeito (${historico.totalRefazer()} restantes)`);
}

function criarNovoMapaPlano(tamanho) {
    encerrarPincelada();
    redimensionarMapa(mapa, tamanho);
    historico.limpar();
    atualizarBotoesHistorico();
    cena.escala.limparFita();
    worker.postMessage({ tipo: 'limpar_cache', id: ++workerJobId });
    cena.atualizarTerreno(mapa, { tipo: 'total' });
    cena.atualizarPedras(mapa);
    camEspectador.posicionarInicial(mapa);
    painelTerreno.atualizarInterface();
    agendarSave();
    registrarAcao(`Criou mapa plano ${tamanho}x${tamanho}`);
    mostrarAviso(`Novo mapa plano ${tamanho} × ${tamanho} m.`);
}

// Painéis inferiores (Regiões e Mundo)
const painelTerreno = criarPainelTerreno({
    mapa,
    executar,
    obterMira: () => ultimoPontoMira,
    obterCamera: () => cena.camera,
    mostrarAviso,
    aoAbrirFecharPainel: (aberto) => {
        if (aberto) {
            encerrarPincelada();
            barraRapidaAberta = false;
            elBarraRapida.classList.remove('aberta');
            controles.liberarMouse();
        }
    },
    aoNovoMapa: criarNovoMapaPlano,
    aoGrade: (ativa) => {
        cena.definirGrade(ativa);
        mostrarAviso(ativa ? 'Grade ligada (1 / 10 / 100 m).' : 'Grade desligada.');
    },
    aoTrazerBoneco: () => {
        if (!ultimoPontoMira) { mostrarAviso('Aponte a mira pro chão primeiro.'); return; }
        cena.escala.moverBonecoPrincipal(mapa, ultimoPontoMira.x, ultimoPontoMira.z);
        agendarSave();
        mostrarAviso('Boneco (1,80 m) movido pra mira.');
    },
    aoAdicionarBoneco: () => {
        if (!ultimoPontoMira) { mostrarAviso('Aponte a mira pro chão primeiro.'); return; }
        const ok = cena.escala.adicionarBoneco(mapa, ultimoPontoMira.x, ultimoPontoMira.z);
        if (ok) { agendarSave(); mostrarAviso('Novo boneco (1,80 m) colocado.'); }
        else mostrarAviso('Limite de 25 bonecos atingido.');
    },
    aoApagarBoneco: () => {
        const ref = ultimoPontoMira || cena.camera.position;
        const ok = cena.escala.apagarBonecoProximo(mapa, ref.x, ref.z);
        if (ok) { agendarSave(); mostrarAviso('Boneco extra apagado.'); }
        else mostrarAviso('Só existe o boneco principal.');
    },
    aoAlternarFita: () => {
        modoFitaAtivo = !modoFitaAtivo;
        elBarraFita.classList.toggle('visivel', modoFitaAtivo);
        if (!modoFitaAtivo) {
            cena.escala.limparFita();
        } else {
            elTextoFita.textContent = 'Aponte e toque em "Marcar" no ponto A';
        }
    },
    aoEscolherPincelNeve: () => {
        const idx = PINCEIS.findIndex((p) => p.id === 'neve');
        if (idx >= 0) definirPincelPorIndice(idx, true);
    },
});

function estaInterfaceBloqueando() {
    return menuAberto || painelTerreno.estaAberto();
}

function abrirFecharMenu(forcar) {
    menuAberto = typeof forcar === 'boolean' ? forcar : !menuAberto;
    elPainelMenu.classList.toggle('aberto', menuAberto);
    elFundoMenu.classList.toggle('aberto', menuAberto);
    if (menuAberto) {
        painelTerreno.fechar();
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
    estaMenuAberto: estaInterfaceBloqueando,
});

// Barra superior, chip da região na mira e fita métrica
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

elChipRegiao.addEventListener('click', () => {
    if (codigoRegiaoMira) painelTerreno.abrirRegiao(codigoRegiaoMira);
});

document.getElementById('btnFitaMarcar').addEventListener('click', () => {
    if (!ultimoPontoMira) { mostrarAviso('Aponte a mira pro chão primeiro.'); return; }
    const res = cena.escala.marcarPontoFita(mapa, ultimoPontoMira.x, ultimoPontoMira.z);
    if (!res) return;
    if (res.estado === 'ponto1') {
        elTextoFita.textContent = 'Ponto A marcado · agora marque o ponto B';
    } else {
        const sinal = res.diffAltura >= 0 ? '+' : '';
        elTextoFita.textContent = `Dist: ${res.distHoriz.toFixed(1)} m · Δh: ${sinal}${res.diffAltura.toFixed(1)} m`;
    }
});

document.getElementById('btnFitaLimpar').addEventListener('click', () => {
    cena.escala.limparFita();
    elTextoFita.textContent = 'Aponte e toque em "Marcar" no ponto A';
});

document.getElementById('btnFitaFechar').addEventListener('click', () => {
    modoFitaAtivo = false;
    elBarraFita.classList.remove('visivel');
    cena.escala.limparFita();
});

// Desfazer, refazer e menu
elBtnDesfazer.addEventListener('click', executarDesfazer);
elBtnRefazer.addEventListener('click', executarRefazer);
elBtnMenuDesfazer.addEventListener('click', executarDesfazer);
elBtnMenuRefazer.addEventListener('click', executarRefazer);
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
elCfgFps.addEventListener('change', () => aplicarEstadoFps(elCfgFps.checked));
try { if (localStorage.getItem('forja_fps') === '1') aplicarEstadoFps(true); } catch (_) {}

elCfgRaio.addEventListener('input', () => { ferramenta.raio = Number(elCfgRaio.value); atualizarInfoPincel(); });
elCfgForca.addEventListener('input', () => {
    const p = PINCEIS[ferramenta.indicePincel];
    if (p.relativo) ferramenta.forcaRelativa = Number(elCfgForca.value) / 100;
    else ferramenta.forcaMetros = Number(elCfgForca.value);
    atualizarInfoPincel();
});
elCfgBorda.addEventListener('input', () => { ferramenta.borda = Number(elCfgBorda.value) / 100; atualizarInfoPincel(); });
elCfgPincel.addEventListener('change', () => {
    const idx = PINCEIS.findIndex((p) => p.id === elCfgPincel.value);
    if (idx >= 0) definirPincelPorIndice(idx, false);
});

// Salva imediatamente ao sair/minimizar o navegador no celular
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') salvamento.salvarAgora(mapa, obterEstadoCamera());
});
window.addEventListener('pagehide', () => salvamento.salvarAgora(mapa, obterEstadoCamera()));

// Inicialização: restaura mapa salvo do IndexedDB ou abre plano com boneco de 1,80 m
async function iniciarMapa() {
    const salvo = await salvamento.carregar();
    if (salvo && salvo.tamanho && salvo.base && salvo.base.length === salvo.tamanho * salvo.tamanho) {
        redimensionarMapa(mapa, salvo.tamanho);
        mapa.minAltura = salvo.minAltura ?? -50;
        mapa.maxAltura = salvo.maxAltura ?? 350;
        mapa.estilo = salvo.estilo || 'estepe_fria';
        mapa.sementeEstilo = salvo.sementeEstilo ?? 70046;
        mapa.tipoBase = salvo.tipoBase || 'plano';
        mapa.semente = salvo.semente ?? 70046;
        mapa.mar = salvo.mar || { ativo: false, nivel: 0 };
        mapa.regioes = Array.isArray(salvo.regioes) ? salvo.regioes : [];
        mapa.bonecos = Array.isArray(salvo.bonecos) && salvo.bonecos.length > 0
            ? salvo.bonecos
            : [{ x: Math.round(mapa.tamanho * 0.5), z: Math.round(mapa.tamanho * 0.5) }];

        mapa.base.set(salvo.base);
        if (salvo.escultura) mapa.escultura.set(salvo.escultura);
        if (salvo.assentamento) mapa.assentamento.set(salvo.assentamento);
        if (salvo.neve) mapa.neve.set(salvo.neve);
        if (salvo.sedimento) mapa.sedimento.set(salvo.sedimento);
        if (salvo.rochaMapa) mapa.rochaMapa.set(salvo.rochaMapa);

        if (mapa.regioes.length > 0) {
            mapa.pesosRegioes = calcularPesosRegioes(mapa.regioes, mapa.tamanho, mapa.sementeEstilo);
            recomputarTonsMapa(mapa);
        }
        recalcularFinal(mapa);
        cena.atualizarTerreno(mapa, { tipo: 'total' });
        cena.atualizarPedras(mapa);

        if (salvo.camera) {
            cena.camera.position.set(salvo.camera.x, salvo.camera.y, salvo.camera.z);
            camEspectador.estado.yaw = salvo.camera.yaw || 0;
            camEspectador.estado.pitch = salvo.camera.pitch || -0.32;
        } else {
            camEspectador.posicionarInicial(mapa);
        }
        mostrarAviso('Mapa anterior restaurado.');
    } else {
        cena.atualizarTerreno(mapa, { tipo: 'total' });
        camEspectador.posicionarInicial(mapa);
    }
    atualizarInfoPincel();
    atualizarBotoesHistorico();
    painelTerreno.atualizarInterface();
}

iniciarMapa();

function resolverModoEfetivo(pincelAtual, acaoEntrada) {
    if (pincelAtual.id === 'neve') return 'neve';
    if (acaoEntrada === 'descer') {
        if (pincelAtual.id === 'descer') return 'subir';
        if (pincelAtual.id === 'ondular') return 'ondular';
        return 'descer';
    }
    return pincelAtual.id;
}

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
let quadroCont = 0;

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
    ultimoPontoMira = pontoMira;

    const pincelAtual = PINCEIS[ferramenta.indicePincel];
    let corAnel = null;

    if (entrada.acao && pontoMira && !estaInterfaceBloqueando()) {
        const modoEfetivo = resolverModoEfetivo(pincelAtual, entrada.acao);
        corAnel = modoEfetivo;

        if (!pincelada.ativa) {
            pincelada.ativa = true;
            pincelada.ultimoX = pontoMira.x;
            pincelada.ultimoZ = pontoMira.z;
            pincelada.alturaNivelar = pontoMira.y;
            if (modoEfetivo !== 'neve') {
                historico.iniciarPasso(mapa, `Pincel: ${modoEfetivo}`);
            }
            registrarAcao(`Usou ${modoEfetivo} (${ferramenta.raio}m)`);
        }

        const dx = pontoMira.x - pincelada.ultimoX;
        const dz = pontoMira.z - pincelada.ultimoZ;
        const pontos = (dx * dx + dz * dz > 0.06)
            ? [[pincelada.ultimoX, pincelada.ultimoZ], [pontoMira.x, pontoMira.z]]
            : [[pontoMira.x, pontoMira.z]];

        if (modoEfetivo === 'neve') {
            executar([{
                op: 'neve',
                nivel: entrada.acao === 'descer' ? 0 : ferramenta.forcaRelativa,
                pontos,
                raio: ferramenta.raio,
                forca: Math.min(1, dt * 8 * entrada.intensidade),
                borda: ferramenta.borda,
            }]);
        } else {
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
        }

        pincelada.ultimoX = pontoMira.x;
        pincelada.ultimoZ = pontoMira.z;
    } else if (!entrada.acao && pincelada.ativa) {
        encerrarPincelada();
    }

    cena.atualizarAnel(mapa, pontoMira, ferramenta.raio, corAnel);

    // Atualiza altura na mira e chip da região
    if (pontoMira) {
        elInfoMira.textContent = `${Math.round(pontoMira.y)} m`;
        if ((quadroCont++ % 6) === 0) {
            const reg = regiaoEm(mapa, pontoMira.x, pontoMira.z);
            if (reg) {
                codigoRegiaoMira = reg.codigo;
                elChipRegiao.textContent = `${reg.codigo} · ${reg.nome}`;
                elChipRegiao.classList.add('visivel');
            } else {
                codigoRegiaoMira = null;
                elChipRegiao.classList.remove('visivel');
            }
        }
    } else {
        elInfoMira.textContent = '—';
        codigoRegiaoMira = null;
        elChipRegiao.classList.remove('visivel');
    }

    cena.renderizar(mapa);
}

window.__forjaIniciou = true;
requestAnimationFrame(quadro);
