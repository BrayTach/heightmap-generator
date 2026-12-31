const ZONA_MORTA = 0.16;
const RAIO_JOYSTICK = 52;

function aplicarZonaMorta(x, y, dz = ZONA_MORTA) {
    const mag = Math.hypot(x, y);
    if (mag <= dz) return { x: 0, y: 0 };
    const escala = Math.min(1, (mag - dz) / (1 - dz)) / mag;
    return { x: x * escala, y: y * escala };
}

/**
 * Gerencia Toque, Controle de Xbox e Teclado/Mouse com detecção automática.
 */
export function criarControles(opcoes) {
    const {
        canvas3d,
        camadaToque,
        elAnalogico,
        elPino,
        btnSubir,
        btnDescer,
        btnCamSubir,
        btnCamDescer,
        aoGirar,
        aoMudarModo,
        aoMudarRaio,
        aoMudarForca,
        aoTrocarPincel,
        aoEscolherPincel,
        aoAlternarMenu,
        aoCriarMarcador,
        aoDesfazer,
        estaMenuAberto,
    } = opcoes;

    const prefereToque = ('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.innerWidth <= 1100;
    let modoAtual = prefereToque ? 'toque' : 'teclado';

    function definirModo(novoModo) {
        if (novoModo === modoAtual) return;
        modoAtual = novoModo;
        aoMudarModo(modoAtual);
    }

    // ==================== ESTADO DE TOQUE ====================
    const toque = {
        moverId: null,
        baseX: 0,
        baseY: 0,
        eixoX: 0,
        eixoY: 0,
        olharId: null,
        olharX: 0,
        olharY: 0,
        acao: null, // 'subir' | 'descer' | null
        camSubirId: null,
        camDescerId: null,
    };

    function iniciarOlhar(e, acao = null) {
        toque.olharId = e.pointerId;
        toque.olharX = e.clientX;
        toque.olharY = e.clientY;
        toque.acao = acao;
        btnSubir.classList.toggle('ativo', acao === 'subir');
        btnDescer.classList.toggle('ativo', acao === 'descer');
    }

    function iniciarAnalogico(e) {
        toque.moverId = e.pointerId;
        toque.baseX = e.clientX;
        toque.baseY = e.clientY;
        toque.eixoX = 0;
        toque.eixoY = 0;
        elAnalogico.style.left = `${e.clientX}px`;
        elAnalogico.style.top = `${e.clientY}px`;
        elPino.style.transform = 'translate(-50%, -50%)';
        elAnalogico.classList.add('visivel');
    }

    camadaToque.addEventListener('pointerdown', (e) => {
        if (estaMenuAberto()) return;
        if (e.pointerType === 'touch') definirModo('toque');
        if (e.pointerType !== 'touch') return;
        e.preventDefault();

        const metadeEsquerda = e.clientX < window.innerWidth * 0.5;
        if (metadeEsquerda && toque.moverId === null) {
            iniciarAnalogico(e);
        } else if (toque.olharId === null) {
            iniciarOlhar(e, null);
        }
    });

    // Segurar Subir ou Descer e arrastar com o mesmo dedo continua virando a câmera
    btnSubir.addEventListener('pointerdown', (e) => {
        if (estaMenuAberto()) return;
        definirModo('toque');
        e.preventDefault();
        e.stopPropagation();
        iniciarOlhar(e, 'subir');
    });

    btnDescer.addEventListener('pointerdown', (e) => {
        if (estaMenuAberto()) return;
        definirModo('toque');
        e.preventDefault();
        e.stopPropagation();
        iniciarOlhar(e, 'descer');
    });

    btnCamSubir.addEventListener('pointerdown', (e) => {
        if (estaMenuAberto()) return;
        definirModo('toque');
        e.preventDefault();
        e.stopPropagation();
        toque.camSubirId = e.pointerId;
        btnCamSubir.classList.add('ativo');
    });

    btnCamDescer.addEventListener('pointerdown', (e) => {
        if (estaMenuAberto()) return;
        definirModo('toque');
        e.preventDefault();
        e.stopPropagation();
        toque.camDescerId = e.pointerId;
        btnCamDescer.classList.add('ativo');
    });

    window.addEventListener('pointermove', (e) => {
        if (e.pointerId === toque.moverId) {
            const dx = e.clientX - toque.baseX;
            const dy = e.clientY - toque.baseY;
            const dist = Math.hypot(dx, dy);
            const lim = Math.min(dist, RAIO_JOYSTICK);
            const ang = Math.atan2(dy, dx);
            const px = Math.cos(ang) * lim;
            const py = Math.sin(ang) * lim;
            elPino.style.transform = `translate(calc(-50% + ${px}px), calc(-50% + ${py}px))`;

            const norm = aplicarZonaMorta(px / RAIO_JOYSTICK, py / RAIO_JOYSTICK, 0.08);
            toque.eixoX = norm.x;
            toque.eixoY = norm.y;
        }

        if (e.pointerId === toque.olharId) {
            const dx = e.clientX - toque.olharX;
            const dy = e.clientY - toque.olharY;
            toque.olharX = e.clientX;
            toque.olharY = e.clientY;
            if (!estaMenuAberto()) {
                aoGirar(dx * 0.0052, dy * 0.0052);
            }
        }
    });

    function soltarPonteiroToque(e) {
        if (e.pointerId === toque.moverId) {
            toque.moverId = null;
            toque.eixoX = 0;
            toque.eixoY = 0;
            elAnalogico.classList.remove('visivel');
        }
        if (e.pointerId === toque.olharId) {
            toque.olharId = null;
            toque.acao = null;
            btnSubir.classList.remove('ativo');
            btnDescer.classList.remove('ativo');
        }
        if (e.pointerId === toque.camSubirId) {
            toque.camSubirId = null;
            btnCamSubir.classList.remove('ativo');
        }
        if (e.pointerId === toque.camDescerId) {
            toque.camDescerId = null;
            btnCamDescer.classList.remove('ativo');
        }
    }

    window.addEventListener('pointerup', soltarPonteiroToque);
    window.addEventListener('pointercancel', soltarPonteiroToque);

    // ==================== TECLADO E MOUSE ====================
    const teclas = new Set();
    const mouse = { esquerdo: false, direito: false, travado: false };

    function campoEmFoco() {
        const tag = document.activeElement?.tagName;
        return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    }

    window.addEventListener('keydown', (e) => {
        definirModo('teclado');

        if (e.code === 'Tab') {
            e.preventDefault();
            aoAlternarMenu();
            return;
        }

        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
            e.preventDefault();
            aoDesfazer();
            return;
        }

        if (estaMenuAberto() || campoEmFoco()) return;

        teclas.add(e.code);

        if (e.code === 'Space') e.preventDefault();
        if (e.code === 'KeyM') aoCriarMarcador();
        if (e.code.startsWith('Digit')) {
            const num = parseInt(e.code.slice(5), 10);
            if (num >= 1 && num <= 6) aoEscolherPincel(num - 1);
        }
    });

    window.addEventListener('keyup', (e) => {
        teclas.delete(e.code);
    });

    window.addEventListener('blur', () => {
        teclas.clear();
        mouse.esquerdo = false;
        mouse.direito = false;
    });

    document.addEventListener('pointerlockchange', () => {
        mouse.travado = document.pointerLockElement === canvas3d;
        if (!mouse.travado) {
            mouse.esquerdo = false;
            mouse.direito = false;
        }
    });

    canvas3d.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') {
            definirModo('toque');
            return;
        }
        definirModo('teclado');
        if (estaMenuAberto()) return;

        if (!mouse.travado && canvas3d.requestPointerLock) {
            canvas3d.requestPointerLock();
            return;
        }
        if (e.button === 0) mouse.esquerdo = true;
        if (e.button === 2) mouse.direito = true;
    });

    window.addEventListener('mouseup', (e) => {
        if (e.button === 0) mouse.esquerdo = false;
        if (e.button === 2) mouse.direito = false;
    });

    window.addEventListener('mousemove', (e) => {
        if (!mouse.travado || estaMenuAberto()) return;
        definirModo('teclado');
        aoGirar(e.movementX * 0.0024, e.movementY * 0.0024);
    });

    canvas3d.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('wheel', (e) => {
        if (estaMenuAberto()) return;
        definirModo('teclado');
        const passo = e.deltaY < 0 ? 2 : -2;
        aoMudarRaio(passo);
    }, { passive: true });

    // ==================== CONTROLE DE XBOX (GAMEPAD API) ====================
    const gpAnt = new Array(18).fill(false);
    let turboControle = false;
    let tempoRepeteRaio = 0;
    let tempoRepeteForca = 0;

    window.addEventListener('gamepadconnected', () => definirModo('controle'));

    function lerGamepad(dt) {
        const lista = navigator.getGamepads ? navigator.getGamepads() : [];
        let gp = null;
        for (const item of lista) {
            if (item && item.connected) { gp = item; break; }
        }
        if (!gp) return null;

        const btn = (i) => Boolean(gp.buttons[i]?.pressed);
        const val = (i) => gp.buttons[i]?.value || 0;
        const clicou = (i) => btn(i) && !gpAnt[i];

        const esq = aplicarZonaMorta(gp.axes[0] || 0, gp.axes[1] || 0);
        const dir = aplicarZonaMorta(gp.axes[2] || 0, gp.axes[3] || 0);

        // Detecta uso real do controle (sem usar o botão B)
        const houveUso = Math.abs(esq.x) > 0 || Math.abs(esq.y) > 0
            || Math.abs(dir.x) > 0 || Math.abs(dir.y) > 0
            || val(6) > 0.08 || val(7) > 0.08
            || [0, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15].some(btn);

        if (houveUso) definirModo('controle');

        if (clicou(9)) aoAlternarMenu();

        if (!estaMenuAberto()) {
            // L3 acelera (aperta para ligar turbo enquanto move ou segura)
            if (clicou(10)) turboControle = !turboControle;
            if (!btn(10) && Math.hypot(esq.x, esq.y) < 0.05) turboControle = false;

            // Olhar com curva suave pra mira fina
            if (dir.x !== 0 || dir.y !== 0) {
                const curvaX = Math.sign(dir.x) * Math.pow(Math.abs(dir.x), 1.4);
                const curvaY = Math.sign(dir.y) * Math.pow(Math.abs(dir.y), 1.4);
                aoGirar(curvaX * 2.4 * dt, curvaY * 2.0 * dt);
            }

            // LB / RB mudam o tamanho do pincel (toque ou segurar)
            const dirRaio = (btn(5) ? 1 : 0) - (btn(4) ? 1 : 0);
            if (clicou(5) || clicou(4)) {
                aoMudarRaio(dirRaio * 2);
                tempoRepeteRaio = 0.32;
            } else if (dirRaio !== 0) {
                tempoRepeteRaio -= dt;
                if (tempoRepeteRaio <= 0) {
                    aoMudarRaio(dirRaio * 2);
                    tempoRepeteRaio = 0.06;
                }
            }

            // Direcional lados troca pincel; cima/baixo muda força
            if (clicou(14)) aoTrocarPincel(-1);
            if (clicou(15)) aoTrocarPincel(1);

            const dirForca = (btn(12) ? 1 : 0) - (btn(13) ? 1 : 0);
            if (clicou(12) || clicou(13)) {
                aoMudarForca(dirForca);
                tempoRepeteForca = 0.32;
            } else if (dirForca !== 0) {
                tempoRepeteForca -= dt;
                if (tempoRepeteForca <= 0) {
                    aoMudarForca(dirForca);
                    tempoRepeteForca = 0.08;
                }
            }

            if (clicou(3)) aoCriarMarcador(); // Y
            if (clicou(11)) aoDesfazer();     // R3
        }

        for (let i = 0; i < gpAnt.length; i++) gpAnt[i] = btn(i);

        return {
            frente: -esq.y,
            lado: esq.x,
            cima: (btn(0) ? 1 : 0) - (btn(2) ? 1 : 0), // A sobe, X desce
            acelerar: turboControle || btn(10),
            rt: val(7),
            lt: val(6),
        };
    }

    /** Lê o estado combinado do quadro atual para câmera e ações de pincel. */
    function lerQuadro(dt) {
        const gp = lerGamepad(dt);
        if (estaMenuAberto()) {
            return { frente: 0, lado: 0, cima: 0, acelerar: false, acao: null, intensidade: 0 };
        }

        // Teclado
        const tecFrente = (teclas.has('KeyW') ? 1 : 0) - (teclas.has('KeyS') ? 1 : 0);
        const tecLado = (teclas.has('KeyD') ? 1 : 0) - (teclas.has('KeyA') ? 1 : 0);
        const tecCima = (teclas.has('Space') ? 1 : 0) - (teclas.has('KeyC') ? 1 : 0);
        const tecTurbo = teclas.has('ShiftLeft') || teclas.has('ShiftRight');

        // Toque
        const toqFrente = -toque.eixoY;
        const toqLado = toque.eixoX;
        const toqCima = (toque.camSubirId !== null ? 1 : 0) - (toque.camDescerId !== null ? 1 : 0);

        const frente = Math.max(-1, Math.min(1, tecFrente + toqFrente + (gp ? gp.frente : 0)));
        const lado = Math.max(-1, Math.min(1, tecLado + toqLado + (gp ? gp.lado : 0)));
        const cima = Math.max(-1, Math.min(1, tecCima + toqCima + (gp ? gp.cima : 0)));
        const acelerar = tecTurbo || Boolean(gp && gp.acelerar);

        // Ação de subir / descer terreno (com intensidade proporcional no RT/LT)
        let acao = null;
        let intensidade = 0;

        if (toque.acao) {
            acao = toque.acao;
            intensidade = 1;
        } else if (mouse.esquerdo) {
            acao = 'subir';
            intensidade = 1;
        } else if (mouse.direito) {
            acao = 'descer';
            intensidade = 1;
        } else if (gp && gp.rt > 0.08) {
            acao = 'subir';
            intensidade = gp.rt;
        } else if (gp && gp.lt > 0.08) {
            acao = 'descer';
            intensidade = gp.lt;
        }

        return { frente, lado, cima, acelerar, acao, intensidade };
    }

    function liberarMouse() {
        if (document.pointerLockElement) document.exitPointerLock();
    }

    // Dispara o modo inicial na interface
    aoMudarModo(modoAtual);

    return {
        lerQuadro,
        liberarMouse,
        obterModo: () => modoAtual,
    };
}
