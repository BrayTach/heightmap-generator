import { ESTILOS, MODELOS_PADRAO, TONS_PRONTOS, CORES_LISTA_REGIAO } from './estilos.js';
import {
    gerarDivisaoMapa,
    criarAreaRetangulo,
    renderizarMiniaturaRegiao,
    carregarModelosUsuario,
    salvarModeloUsuario,
} from './regioes.js';
import { regiaoEm } from './mapa.js';

const $ = (id) => document.getElementById(id);

/**
 * Controla os painéis inferiores (Regiões e Mundo), vista de cima interativa,
 * divisão do mapa, 4 miniaturas ("Outras opções"), tons, mar, neve e escala.
 */
export function criarPainelTerreno(ctx) {
    const {
        mapa,
        executar,
        obterMira,
        obterCamera,
        mostrarAviso,
        aoAbrirFecharPainel,
        aoNovoMapa,
        aoGrade,
        aoTrazerBoneco,
        aoAdicionarBoneco,
        aoApagarBoneco,
        aoAlternarFita,
        aoEscolherPincelNeve,
    } = ctx;

    const elFundo = $('fundoGaveta');
    const elGavetaRegioes = $('gavetaRegioes');
    const elGavetaMundo = $('gavetaMundo');
    const elCanvasCima = $('canvasMapaCima');
    const elListaRegioes = $('listaRegioes');
    const elAbaVisao = $('abaRegVisao');
    const elAbaDividir = $('abaRegDividir');
    const elAbaCriar = $('abaRegCriar');
    const elAbaEditar = $('abaRegEditar');
    const elListaDivModelos = $('listaDivModelos');
    const elGradeOpcoes = $('gradeOutrasOpcoes');

    let painelAberto = null; // 'regioes' | 'mundo' | null
    let codigoSelecionado = null;
    let modoDesenho = false;
    let pontosDesenho = [];
    let timerSlider = null;

    function todosModelos() {
        return [...MODELOS_PADRAO, ...carregarModelosUsuario()];
    }

    function abrirPainel(qual, codigoRegiao = null) {
        painelAberto = qual;
        elFundo.classList.toggle('aberto', qual !== null);
        elGavetaRegioes.classList.toggle('aberto', qual === 'regioes');
        elGavetaMundo.classList.toggle('aberto', qual === 'mundo');

        if (qual === 'regioes') {
            if (codigoRegiao) {
                codigoSelecionado = codigoRegiao;
                mostrarSubAba('editar');
            } else {
                mostrarSubAba('visao');
            }
            atualizarInterface();
        } else if (qual === 'mundo') {
            atualizarControlesMundo();
        } else {
            modoDesenho = false;
            pontosDesenho = [];
        }

        if (aoAbrirFecharPainel) aoAbrirFecharPainel(qual !== null);
    }

    function fechar() {
        if (painelAberto !== null) abrirPainel(null);
    }

    function mostrarSubAba(nome) {
        elAbaVisao.hidden = nome !== 'visao';
        elAbaDividir.hidden = nome !== 'dividir';
        elAbaCriar.hidden = nome !== 'criar';
        elAbaEditar.hidden = nome !== 'editar';
        if (nome !== 'criar') {
            modoDesenho = false;
            pontosDesenho = [];
        }
        if (nome === 'dividir') montarSeletoresDivisao();
        if (nome === 'editar') preencherEditorRegiao();
        if (nome === 'visao' || nome === 'criar') desenharMapaCima();
    }

    // ==================== VISTA DE CIMA INTERATIVA ====================
    function desenharMapaCima() {
        const c = elCanvasCima;
        if (!c) return;
        const ctx2 = c.getContext('2d');
        const w = c.width;
        const h = c.height;
        const tam = mapa.tamanho;

        ctx2.fillStyle = mapa.mar.ativo ? '#1c445c' : '#1b2632';
        ctx2.fillRect(0, 0, w, h);

        // Grade sutil na vista de cima
        ctx2.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx2.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
            const p = (i / 4) * w;
            ctx2.beginPath(); ctx2.moveTo(p, 0); ctx2.lineTo(p, h); ctx2.stroke();
            ctx2.beginPath(); ctx2.moveTo(0, p); ctx2.lineTo(w, p); ctx2.stroke();
        }

        for (let i = 0; i < mapa.regioes.length; i++) {
            const reg = mapa.regioes[i];
            if (!reg.area || reg.area.length < 3) continue;
            ctx2.beginPath();
            for (let k = 0; k < reg.area.length; k++) {
                const px = (reg.area[k][0] / (tam - 1)) * w;
                const py = (reg.area[k][1] / (tam - 1)) * h;
                if (k === 0) ctx2.moveTo(px, py);
                else ctx2.lineTo(px, py);
            }
            ctx2.closePath();
            const sel = reg.codigo === codigoSelecionado;
            ctx2.fillStyle = (reg.cor || '#5ec28f') + (sel ? '88' : '4c');
            ctx2.fill();
            ctx2.strokeStyle = sel ? '#ffffff' : (reg.cor || '#5ec28f');
            ctx2.lineWidth = sel ? 2.5 : 1.4;
            ctx2.stroke();

            // Rótulo no centro da região
            let cx = 0, cz = 0;
            for (let k = 0; k < reg.area.length; k++) {
                cx += reg.area[k][0];
                cz += reg.area[k][1];
            }
            cx = (cx / reg.area.length / (tam - 1)) * w;
            cz = (cz / reg.area.length / (tam - 1)) * h;
            ctx2.fillStyle = '#ffffff';
            ctx2.font = '700 12px sans-serif';
            ctx2.textAlign = 'center';
            ctx2.fillText(reg.trancada ? `${reg.codigo} 🔒` : reg.codigo, cx, cz + 4);
        }

        // Pontos sendo desenhados manualmente
        if (pontosDesenho.length > 0) {
            ctx2.beginPath();
            for (let i = 0; i < pontosDesenho.length; i++) {
                const px = (pontosDesenho[i][0] / (tam - 1)) * w;
                const py = (pontosDesenho[i][1] / (tam - 1)) * h;
                if (i === 0) ctx2.moveTo(px, py);
                else ctx2.lineTo(px, py);
            }
            if (pontosDesenho.length >= 3) ctx2.closePath();
            ctx2.fillStyle = 'rgba(124, 196, 255, 0.25)';
            ctx2.fill();
            ctx2.strokeStyle = '#7cc4ff';
            ctx2.lineWidth = 2;
            ctx2.stroke();

            for (const p of pontosDesenho) {
                const px = (p[0] / (tam - 1)) * w;
                const py = (p[1] / (tam - 1)) * h;
                ctx2.beginPath();
                ctx2.arc(px, py, 4.5, 0, Math.PI * 2);
                ctx2.fillStyle = '#ffffff';
                ctx2.fill();
            }
        }

        // Posição atual da câmera
        const cam = obterCamera();
        if (cam) {
            const cx = Math.max(4, Math.min(w - 4, (cam.position.x / (tam - 1)) * w));
            const cz = Math.max(4, Math.min(h - 4, (cam.position.z / (tam - 1)) * h));
            ctx2.beginPath();
            ctx2.arc(cx, cz, 4.5, 0, Math.PI * 2);
            ctx2.fillStyle = '#ffd166';
            ctx2.fill();
        }
    }

    elCanvasCima.addEventListener('click', (e) => {
        const rect = elCanvasCima.getBoundingClientRect();
        const fx = (e.clientX - rect.left) / rect.width;
        const fz = (e.clientY - rect.top) / rect.height;
        const x = Math.max(0, Math.min(mapa.tamanho - 1, Math.round(fx * (mapa.tamanho - 1))));
        const z = Math.max(0, Math.min(mapa.tamanho - 1, Math.round(fz * (mapa.tamanho - 1))));

        if (modoDesenho) {
            pontosDesenho.push([x, z]);
            $('infoPontosDesenho').textContent = `${pontosDesenho.length} ponto(s) marcado(s)`;
            desenharMapaCima();
            return;
        }

        const reg = regiaoEm(mapa, x, z);
        if (reg) {
            codigoSelecionado = reg.codigo;
            mostrarSubAba('editar');
        }
    });

    // ==================== LISTA DE REGIÕES ====================
    function renderizarListaRegioes() {
        elListaRegioes.innerHTML = '';
        if (mapa.regioes.length === 0) {
            elListaRegioes.innerHTML = '<p class="texto-vazio">Nenhuma região ainda. Toque em "Dividir mapa" ou "+ Criar".</p>';
            return;
        }
        for (const reg of mapa.regioes) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'item-regiao';
            btn.innerHTML = `
                <span class="cor-regiao" style="background:${reg.cor || '#5ec28f'}"></span>
                <span class="cod-regiao">${reg.codigo}</span>
                <span class="nome-regiao">${reg.nome}${reg.costeira ? ' · Mar' : ''}</span>
                <span class="tag-regiao">${reg.trancada ? '🔒' : `Rel ${reg.relevo}`}</span>
            `;
            btn.addEventListener('click', () => {
                codigoSelecionado = reg.codigo;
                mostrarSubAba('editar');
            });
            elListaRegioes.appendChild(btn);
        }
    }

    // ==================== DIVIDIR O MAPA ====================
    function montarSeletoresDivisao() {
        const qtd = Number($('cfgDivQtd').value);
        const modelos = todosModelos();
        elListaDivModelos.innerHTML = '';
        for (let i = 0; i < qtd; i++) {
            const row = document.createElement('div');
            row.className = 'linha-div-modelo';
            const padrao = MODELOS_PADRAO[i % MODELOS_PADRAO.length].id;
            const opts = modelos.map((m) => `<option value="${m.id}"${m.id === padrao ? ' selected' : ''}>${m.nome}</option>`).join('');
            row.innerHTML = `<span>R${i + 1}</span><select data-div-idx="${i}">${opts}</select>`;
            elListaDivModelos.appendChild(row);
        }
    }

    $('cfgDivQtd').addEventListener('change', montarSeletoresDivisao);

    $('btnAplicarDivisao').addEventListener('click', () => {
        const qtd = Number($('cfgDivQtd').value);
        const lado = $('cfgDivLado').value;
        const selects = Array.from(elListaDivModelos.querySelectorAll('select'));
        const modelosIds = selects.map((s) => s.value);
        const sem = Math.floor(Math.random() * 90000) + 100;

        // Remove regiões destrancadas anteriores antes de dividir
        const comandos = [];
        for (const r of mapa.regioes) {
            if (!r.trancada) comandos.push({ op: 'apagar_regiao', codigo: r.codigo });
        }
        const novas = gerarDivisaoMapa(mapa.tamanho, qtd, lado, sem, modelosIds);
        comandos.push(...novas);

        if (novas.some((r) => r.costeira) && !mapa.mar.ativo) {
            comandos.push({ op: 'mar', nivel: 0, ativo: true });
        }

        const res = executar(comandos);
        if (!res.ok && res.recusados.length > 0) {
            mostrarAviso(res.recusados[0].motivo);
        } else {
            mostrarAviso(`Mapa dividido em ${qtd} regiões.`);
        }
        mostrarSubAba('visao');
        atualizarInterface();
    });

    // ==================== CRIAR REGIÃO MANUAL ====================
    function proximoCodigoRegiao() {
        let n = 1;
        while (mapa.regioes.some((r) => r.codigo === `R${n}`)) n++;
        return `R${n}`;
    }

    function criarRegiaoComArea(area) {
        const idMod = $('cfgCriarModelo').value;
        const mod = todosModelos().find((m) => m.id === idMod) || MODELOS_PADRAO[0];
        const codigo = proximoCodigoRegiao();
        const cmds = [{
            op: 'regiao',
            codigo,
            nome: mod.nome,
            area,
            relevo: mod.relevo,
            rochas: mod.rochas,
            largura: mod.largura ?? 10,
            aspereza: mod.aspereza ?? 10,
            transicao: mod.transicao ?? 80,
            semente: Math.floor(Math.random() * 99999),
            costeira: Boolean(mod.costeira),
            bordaMar: mod.bordaMar || 'praia',
            cor: CORES_LISTA_REGIAO[mapa.regioes.length % CORES_LISTA_REGIAO.length],
            tomCor: mod.tomCor || '#8b9376',
            tomForca: mod.tomForca || 0,
        }];
        if (mod.costeira && !mapa.mar.ativo) cmds.push({ op: 'mar', nivel: 0, ativo: true });
        const res = executar(cmds);
        if (!res.ok) {
            mostrarAviso(res.recusados[0]?.motivo || 'Não foi possível criar.');
            return;
        }
        codigoSelecionado = codigo;
        mostrarAviso(`Região ${codigo} criada.`);
        mostrarSubAba('editar');
        atualizarInterface();
    }

    $('btnCriarMedidas').addEventListener('click', () => {
        const larg = Math.max(20, Math.min(mapa.tamanho, Number($('cfgCriarLarg').value) || 180));
        const comp = Math.max(20, Math.min(mapa.tamanho, Number($('cfgCriarComp').value) || 180));
        const mira = obterMira();
        const cx = mira ? mira.x : mapa.tamanho * 0.5;
        const cz = mira ? mira.z : mapa.tamanho * 0.5;
        criarRegiaoComArea(criarAreaRetangulo(cx, cz, larg, comp, mapa.tamanho));
    });

    $('btnIniciarContorno').addEventListener('click', () => {
        modoDesenho = true;
        pontosDesenho = [];
        $('infoPontosDesenho').textContent = 'Toque no mapa acima (3+ pontos)';
        desenharMapaCima();
    });

    $('btnPontoMira').addEventListener('click', () => {
        const mira = obterMira();
        if (!mira) { mostrarAviso('Aponte a mira pro chão primeiro.'); return; }
        modoDesenho = true;
        pontosDesenho.push([Math.round(mira.x), Math.round(mira.z)]);
        $('infoPontosDesenho').textContent = `${pontosDesenho.length} ponto(s) marcado(s)`;
        desenharMapaCima();
    });

    $('btnConcluirContorno').addEventListener('click', () => {
        if (pontosDesenho.length < 3) {
            mostrarAviso('Marque pelo menos 3 pontos para fechar a região.');
            return;
        }
        const copia = pontosDesenho.map((p) => [p[0], p[1]]);
        pontosDesenho = [];
        modoDesenho = false;
        criarRegiaoComArea(copia);
    });

    // ==================== EDITAR REGIÃO SELECIONADA ====================
    function obterRegiaoAtual() {
        return mapa.regioes.find((r) => r.codigo === codigoSelecionado) || null;
    }

    function preencherEditorRegiao() {
        const reg = obterRegiaoAtual();
        if (!reg) { mostrarSubAba('visao'); return; }

        $('edRegCodigo').textContent = reg.codigo;
        $('edRegNome').value = reg.nome;
        $('btnTrancarReg').textContent = reg.trancada ? '🔒 Trancada' : '🔓 Trancar';
        $('btnTrancarReg').classList.toggle('ativo', Boolean(reg.trancada));

        const campos = [
            ['edRelevo', 'valEdRelevo', reg.relevo, ''],
            ['edRochas', 'valEdRochas', reg.rochas, ''],
            ['edLargura', 'valEdLargura', reg.largura, ''],
            ['edAspereza', 'valEdAspereza', reg.aspereza, ''],
            ['edTransicao', 'valEdTransicao', reg.transicao, ' m'],
        ];
        for (const [id, idVal, valor, suf] of campos) {
            $(id).value = String(valor);
            $(id).disabled = Boolean(reg.trancada);
            $(idVal).textContent = `${valor}${suf}`;
        }

        $('edCosteira').checked = Boolean(reg.costeira);
        $('edCosteira').disabled = Boolean(reg.trancada);
        $('edBordaMar').value = reg.bordaMar || 'praia';
        $('edBordaMar').disabled = Boolean(reg.trancada);
        $('linhaBordaMar').hidden = !reg.costeira;

        $('edTomCor').value = reg.tomCor || '#a89b6a';
        $('edTomCor').disabled = Boolean(reg.trancada);
        const pctTom = Math.round((reg.tomForca || 0) * 100);
        $('edTomForca').value = String(pctTom);
        $('edTomForca').disabled = Boolean(reg.trancada);
        $('valEdTomForca').textContent = `${pctTom}%`;

        $('btnOutrasOpcoes').disabled = Boolean(reg.trancada);
        $('btnApagarReg').disabled = Boolean(reg.trancada);
        elGradeOpcoes.hidden = true;

        // Modelos prontos + modelos salvos do usuário
        const boxMod = $('botoesModelosReg');
        boxMod.innerHTML = '';
        for (const mod of todosModelos()) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'chip-mini';
            b.textContent = mod.nome;
            b.disabled = Boolean(reg.trancada);
            b.addEventListener('click', () => {
                const cmds = [{
                    op: 'regiao',
                    codigo: reg.codigo,
                    nome: mod.nome,
                    relevo: mod.relevo,
                    rochas: mod.rochas,
                    largura: mod.largura ?? 10,
                    aspereza: mod.aspereza ?? 10,
                    costeira: Boolean(mod.costeira),
                    bordaMar: mod.bordaMar || 'praia',
                }];
                if (mod.costeira && !mapa.mar.ativo) cmds.push({ op: 'mar', nivel: 0, ativo: true });
                executar(cmds);
                preencherEditorRegiao();
            });
            boxMod.appendChild(b);
        }

        // Tons prontos
        const boxTons = $('botoesTonsReg');
        boxTons.innerHTML = '';
        for (const tom of TONS_PRONTOS) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'chip-mini';
            b.disabled = Boolean(reg.trancada);
            b.innerHTML = `<span class="bolinha-cor" style="background:${tom.cor}"></span>${tom.nome}`;
            b.addEventListener('click', () => {
                executar([{ op: 'tom', regiao: reg.codigo, cor: tom.cor, forca: tom.forca }]);
                preencherEditorRegiao();
            });
            boxTons.appendChild(b);
        }
    }

    function enviarAlteracaoRegiao(mudanca, imediato = false) {
        const reg = obterRegiaoAtual();
        if (!reg) return;
        const rodar = () => {
            const res = executar([{ op: 'regiao', codigo: reg.codigo, ...mudanca }]);
            if (!res.ok) mostrarAviso(res.recusados[0]?.motivo || 'Região trancada.');
        };
        clearTimeout(timerSlider);
        if (imediato) rodar();
        else timerSlider = setTimeout(rodar, 120);
    }

    for (const [id, idVal, campo, suf] of [
        ['edRelevo', 'valEdRelevo', 'relevo', ''],
        ['edRochas', 'valEdRochas', 'rochas', ''],
        ['edLargura', 'valEdLargura', 'largura', ''],
        ['edAspereza', 'valEdAspereza', 'aspereza', ''],
        ['edTransicao', 'valEdTransicao', 'transicao', ' m'],
    ]) {
        $(id).addEventListener('input', () => {
            const v = Number($(id).value);
            $(idVal).textContent = `${v}${suf}`;
            enviarAlteracaoRegiao({ [campo]: v }, false);
        });
    }

    $('edRegNome').addEventListener('change', () => {
        enviarAlteracaoRegiao({ nome: $('edRegNome').value.trim() || codigoSelecionado }, true);
        renderizarListaRegioes();
    });

    $('edCosteira').addEventListener('change', () => {
        const c = $('edCosteira').checked;
        $('linhaBordaMar').hidden = !c;
        enviarAlteracaoRegiao({ costeira: c }, true);
        if (c && !mapa.mar.ativo) executar([{ op: 'mar', nivel: 0, ativo: true }]);
    });

    $('edBordaMar').addEventListener('change', () => {
        enviarAlteracaoRegiao({ bordaMar: $('edBordaMar').value }, true);
    });

    function aplicarTomManual() {
        const reg = obterRegiaoAtual();
        if (!reg) return;
        const forca = Number($('edTomForca').value) / 100;
        $('valEdTomForca').textContent = `${Math.round(forca * 100)}%`;
        executar([{ op: 'tom', regiao: reg.codigo, cor: $('edTomCor').value, forca }]);
    }
    $('edTomCor').addEventListener('input', aplicarTomManual);
    $('edTomForca').addEventListener('input', aplicarTomManual);

    $('btnTrancarReg').addEventListener('click', () => {
        const reg = obterRegiaoAtual();
        if (!reg) return;
        executar([{ op: 'regiao', codigo: reg.codigo, trancada: !reg.trancada }]);
        preencherEditorRegiao();
        renderizarListaRegioes();
        desenharMapaCima();
    });

    $('btnSalvarModelo').addEventListener('click', () => {
        const reg = obterRegiaoAtual();
        if (!reg) return;
        const nome = prompt('Nome do seu modelo de região:', reg.nome);
        if (!nome || !nome.trim()) return;
        salvarModeloUsuario({
            id: `usr_${Date.now()}`,
            nome: nome.trim().slice(0, 24),
            relevo: reg.relevo,
            rochas: reg.rochas,
            largura: reg.largura,
            aspereza: reg.aspereza,
            transicao: reg.transicao,
            costeira: Boolean(reg.costeira),
            bordaMar: reg.bordaMar || 'praia',
            tomCor: reg.tomCor || '#8b9376',
            tomForca: reg.tomForca || 0,
        });
        mostrarAviso(`Modelo "${nome.trim()}" salvo.`);
        preencherEditorRegiao();
    });

    $('btnOutrasOpcoes').addEventListener('click', () => {
        const reg = obterRegiaoAtual();
        if (!reg || reg.trancada) return;
        elGradeOpcoes.innerHTML = '';
        elGradeOpcoes.hidden = false;

        for (let i = 0; i < 4; i++) {
            const sem = Math.floor(Math.random() * 98000) + 100;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'card-miniatura';
            const cvs = document.createElement('canvas');
            cvs.width = 92;
            cvs.height = 92;
            renderizarMiniaturaRegiao(cvs, mapa.estilo, mapa.sementeEstilo, { ...reg, semente: sem }, mapa.tamanho, mapa.mar.nivel);
            const leg = document.createElement('span');
            leg.textContent = `Opção ${i + 1}`;
            btn.append(cvs, leg);
            btn.addEventListener('click', () => {
                enviarAlteracaoRegiao({ semente: sem }, true);
                elGradeOpcoes.hidden = true;
                mostrarAviso(`Aplicada opção ${i + 1} em ${reg.codigo}.`);
            });
            elGradeOpcoes.appendChild(btn);
        }
    });

    $('btnApagarReg').addEventListener('click', () => {
        const reg = obterRegiaoAtual();
        if (!reg) return;
        const res = executar([{ op: 'apagar_regiao', codigo: reg.codigo }]);
        if (!res.ok) { mostrarAviso(res.recusados[0]?.motivo || 'Região trancada.'); return; }
        codigoSelecionado = null;
        mostrarAviso(`Região ${reg.codigo} apagada.`);
        mostrarSubAba('visao');
        atualizarInterface();
    });

    // ==================== PAINEL MUNDO (ESTILO, MAR, NEVE, EROSÃO, ESCALA) ====================
    function atualizarControlesMundo() {
        $('cfgEstiloNome').value = mapa.estilo;
        $('cfgEstiloSemente').value = String(mapa.sementeEstilo);
        $('cfgMarAtivo').checked = Boolean(mapa.mar.ativo);
        $('cfgMarNivel').value = String(mapa.mar.nivel);
        $('valMarNivel').textContent = `${mapa.mar.nivel} m`;
        $('cfgNovoTam').value = String(mapa.tamanho);
    }

    $('btnAplicarEstilo').addEventListener('click', () => {
        const sem = Math.max(0, Math.min(999999, parseInt($('cfgEstiloSemente').value, 10) || 123));
        executar([{ op: 'estilo', nome: $('cfgEstiloNome').value, semente: sem }]);
        mostrarAviso('Gerando estilo...');
    });

    $('btnEstiloAleatorio').addEventListener('click', () => {
        const sem = Math.floor(Math.random() * 99999);
        $('cfgEstiloSemente').value = String(sem);
        executar([{ op: 'estilo', nome: $('cfgEstiloNome').value, semente: sem }]);
        mostrarAviso('Gerando nova semente...');
    });

    $('cfgMarAtivo').addEventListener('change', () => {
        executar([{ op: 'mar', nivel: Number($('cfgMarNivel').value), ativo: $('cfgMarAtivo').checked }]);
    });

    $('cfgMarNivel').addEventListener('input', () => {
        const n = Number($('cfgMarNivel').value);
        $('valMarNivel').textContent = `${n} m`;
        executar([{ op: 'mar', nivel: n, ativo: $('cfgMarAtivo').checked }]);
    });

    $('btnNeveAuto').addEventListener('click', () => {
        const alt = Number($('cfgNeveAlt').value);
        executar([{ op: 'neve', auto: true, alturaMin: alt, nivel: 0.95 }]);
        mostrarAviso(`Neve aplicada acima de ${alt} m.`);
    });

    $('cfgNeveAlt').addEventListener('input', () => {
        $('valNeveAlt').textContent = `${$('cfgNeveAlt').value} m`;
    });

    $('btnLimparNeve').addEventListener('click', () => {
        executar([{ op: 'neve', auto: true, alturaMin: 999, nivel: 0 }]);
        mostrarAviso('Neve removida.');
    });

    $('btnIrPincelNeve').addEventListener('click', () => {
        fechar();
        if (aoEscolherPincelNeve) aoEscolherPincelNeve();
    });

    $('btnErosaoAgua').addEventListener('click', () => {
        const forca = Number($('cfgErosaoForca').value) / 100;
        executar([{ op: 'erosao', modo: 'agua', forca }]);
        mostrarAviso('Calculando erosão de água...');
    });

    $('btnErosaoEncosta').addEventListener('click', () => {
        const forca = Number($('cfgErosaoForca').value) / 100;
        executar([{ op: 'erosao', modo: 'encosta', forca }]);
        mostrarAviso('Calculando erosão de encosta...');
    });

    $('cfgErosaoForca').addEventListener('input', () => {
        $('valErosaoForca').textContent = `${$('cfgErosaoForca').value}%`;
    });

    $('cfgGrade').addEventListener('change', () => {
        if (aoGrade) aoGrade($('cfgGrade').checked);
    });

    $('btnTrazerBoneco').addEventListener('click', () => { fechar(); aoTrazerBoneco(); });
    $('btnMaisBoneco').addEventListener('click', () => { fechar(); aoAdicionarBoneco(); });
    $('btnApagarBoneco').addEventListener('click', () => { aoApagarBoneco(); });
    $('btnFitaMetrica').addEventListener('click', () => { fechar(); aoAlternarFita(); });

    $('btnCriarMapaPlano').addEventListener('click', () => {
        const tam = Number($('cfgNovoTam').value);
        if (!confirm(`Criar novo mapa plano ${tam} × ${tam} m? Isso apaga o mapa atual.`)) return;
        fechar();
        aoNovoMapa(tam);
    });

    // Navegação dos botões da gaveta
    $('btnAbrirRegioes').addEventListener('click', () => abrirPainel('regioes'));
    $('btnAbrirMundo').addEventListener('click', () => abrirPainel('mundo'));
    $('btnFecharRegioes').addEventListener('click', fechar);
    $('btnFecharMundo').addEventListener('click', fechar);
    elFundo.addEventListener('click', fechar);
    $('btnIrDividir').addEventListener('click', () => mostrarSubAba('dividir'));
    $('btnIrCriar').addEventListener('click', () => {
        const sel = $('cfgCriarModelo');
        sel.innerHTML = todosModelos().map((m) => `<option value="${m.id}">${m.nome}</option>`).join('');
        mostrarSubAba('criar');
    });
    $('btnVoltarDiv').addEventListener('click', () => mostrarSubAba('visao'));
    $('btnVoltarCriar').addEventListener('click', () => mostrarSubAba('visao'));
    $('btnVoltarEd').addEventListener('click', () => {
        codigoSelecionado = null;
        mostrarSubAba('visao');
    });

    // Preenche opções de estilo
    $('cfgEstiloNome').innerHTML = Object.values(ESTILOS)
        .map((e) => `<option value="${e.id}">${e.nome}</option>`).join('');

    function atualizarInterface() {
        renderizarListaRegioes();
        if (painelAberto === 'regioes') {
            desenharMapaCima();
            if (!elAbaEditar.hidden) preencherEditorRegiao();
        } else if (painelAberto === 'mundo') {
            atualizarControlesMundo();
        }
    }

    return {
        abrirRegiao: (codigo) => abrirPainel('regioes', codigo),
        fechar,
        estaAberto: () => painelAberto !== null,
        atualizarInterface,
    };
}
