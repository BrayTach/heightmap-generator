import { TIPOS_BASE, gerarBase, recomputarTonsMapa } from './mapa.js';
import { ESTILOS, CORES_LISTA_REGIAO } from './estilos.js';
import { calcularBboxPoligono } from './regioes.js';
import { aplicarComandoPincel, aplicarComandoNeve } from './pinceis.js';

const MODOS_PINCEL = ['subir', 'descer', 'alisar', 'nivelar', 'penhasco', 'ondular'];
const MODOS_EROSAO = ['agua', 'encosta'];

function numeroValido(v, min, max) {
    return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function corHexValida(c) {
    return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
}

function validarListaPontos(lista, tamanho, nomeCampo, minimo = 1) {
    if (!Array.isArray(lista) || lista.length < minimo) {
        return `Campo "${nomeCampo}" precisa ter pelo menos ${minimo} ponto(s) [x, z].`;
    }
    const max = tamanho - 1;
    for (let i = 0; i < lista.length; i++) {
        const pt = lista[i];
        if (!Array.isArray(pt) || pt.length < 2) {
            return `Ponto ${i} em "${nomeCampo}" está em formato inválido.`;
        }
        if (!numeroValido(pt[0], 0, max) || !numeroValido(pt[1], 0, max)) {
            return `Ponto [${pt[0]}, ${pt[1]}] está fora do mapa (0 a ${max} m).`;
        }
    }
    return null;
}

function unirArea(a, b) {
    if (!b) return a;
    if (!a) return { ...b };
    return {
        x0: Math.min(a.x0, b.x0),
        z0: Math.min(a.z0, b.z0),
        x1: Math.max(a.x1, b.x1),
        z1: Math.max(a.z1, b.z1),
    };
}

/** Valida um único comando JSON antes de aplicar. Retorna null se válido ou o motivo. */
export function validarComando(cmd, mapa) {
    if (!cmd || typeof cmd !== 'object' || typeof cmd.op !== 'string') {
        return 'Comando inválido: falta o campo "op".';
    }

    const tam = mapa.tamanho;

    switch (cmd.op) {
        case 'pincel': {
            if (!MODOS_PINCEL.includes(cmd.modo)) {
                return `Modo de pincel inválido: "${cmd.modo}".`;
            }
            const erroPts = validarListaPontos(cmd.pontos, tam, 'pontos', 1);
            if (erroPts) return erroPts;
            if (!numeroValido(cmd.raio, 1, 200)) {
                return `Raio fora do limite (1 a 200 m): ${cmd.raio}.`;
            }
            const ehRelativo = cmd.modo === 'alisar' || cmd.modo === 'nivelar' || cmd.modo === 'penhasco';
            const forcaMax = ehRelativo ? 1 : 200;
            if (!numeroValido(cmd.forca, 0.001, forcaMax)) {
                return `Força fora do limite (0 a ${forcaMax}): ${cmd.forca}.`;
            }
            if (!numeroValido(cmd.borda, 0, 1)) {
                return `Borda precisa ficar entre 0 e 1: ${cmd.borda}.`;
            }
            if (cmd.alturaAlvo !== undefined && !numeroValido(cmd.alturaAlvo, mapa.minAltura, mapa.maxAltura)) {
                return `Altura alvo fora dos limites do mapa: ${cmd.alturaAlvo}.`;
            }
            return null;
        }

        case 'estilo': {
            if (!ESTILOS[cmd.nome]) {
                return `Estilo desconhecido: "${cmd.nome}".`;
            }
            if (!Number.isInteger(cmd.semente) || cmd.semente < 0 || cmd.semente > 9999999) {
                return `Semente do estilo inválida: ${cmd.semente}.`;
            }
            return null;
        }

        case 'regiao': {
            if (typeof cmd.codigo !== 'string' || !cmd.codigo.trim()) {
                return 'Falta o código da região (ex: "R1").';
            }
            const existente = mapa.regioes.find((r) => r.codigo === cmd.codigo);
            if (existente && existente.trancada && cmd.trancada !== false) {
                return `A região ${cmd.codigo} está trancada. Destranque para alterar.`;
            }
            const areaUsada = cmd.area !== undefined ? cmd.area : existente?.area;
            const erroArea = validarListaPontos(areaUsada, tam, 'area', 3);
            if (erroArea) return erroArea;

            if (cmd.relevo !== undefined && !numeroValido(cmd.relevo, 0, 20)) return `Relevo fora do limite (0 a 20): ${cmd.relevo}.`;
            if (cmd.rochas !== undefined && !numeroValido(cmd.rochas, 0, 20)) return `Rochas fora do limite (0 a 20): ${cmd.rochas}.`;
            if (cmd.largura !== undefined && !numeroValido(cmd.largura, 0, 20)) return `Largura fora do limite (0 a 20): ${cmd.largura}.`;
            if (cmd.aspereza !== undefined && !numeroValido(cmd.aspereza, 0, 20)) return `Aspereza fora do limite (0 a 20): ${cmd.aspereza}.`;
            if (cmd.transicao !== undefined && !numeroValido(cmd.transicao, 5, 300)) return `Transição fora do limite (5 a 300 m): ${cmd.transicao}.`;
            if (cmd.semente !== undefined && (!Number.isInteger(cmd.semente) || cmd.semente < 0 || cmd.semente > 9999999)) {
                return `Semente da região inválida: ${cmd.semente}.`;
            }
            if (cmd.bordaMar !== undefined && cmd.bordaMar !== 'praia' && cmd.bordaMar !== 'barranco') {
                return `Borda do mar inválida: "${cmd.bordaMar}".`;
            }
            return null;
        }

        case 'apagar_regiao': {
            if (typeof cmd.codigo !== 'string' || !cmd.codigo.trim()) {
                return 'Informe o código da região para apagar.';
            }
            const alvo = mapa.regioes.find((r) => r.codigo === cmd.codigo);
            if (!alvo) return `Região "${cmd.codigo}" não encontrada.`;
            if (alvo.trancada) return `A região ${cmd.codigo} está trancada. Destranque antes de apagar.`;
            return null;
        }

        case 'mar': {
            if (!numeroValido(cmd.nivel, mapa.minAltura, mapa.maxAltura)) {
                return `Nível do mar fora dos limites (${mapa.minAltura} a ${mapa.maxAltura} m): ${cmd.nivel}.`;
            }
            return null;
        }

        case 'neve': {
            if (!numeroValido(cmd.nivel ?? 0.8, 0, 1)) {
                return `Nível de neve precisa ficar entre 0 e 1: ${cmd.nivel}.`;
            }
            if (cmd.auto) return null;
            if (Array.isArray(cmd.pontos)) {
                const erroPts = validarListaPontos(cmd.pontos, tam, 'pontos', 1);
                if (erroPts) return erroPts;
                if (!numeroValido(cmd.raio, 1, 200)) return `Raio de neve fora do limite (1 a 200 m): ${cmd.raio}.`;
                return null;
            }
            const erroArea = validarListaPontos(cmd.area, tam, 'area', 3);
            if (erroArea) return erroArea;
            if (!numeroValido(cmd.transicao ?? 30, 0, 300)) {
                return `Transição de neve fora do limite (0 a 300 m): ${cmd.transicao}.`;
            }
            return null;
        }

        case 'erosao': {
            if (!MODOS_EROSAO.includes(cmd.modo)) {
                return `Modo de erosão inválido: "${cmd.modo}".`;
            }
            if (!numeroValido(cmd.forca, 0.01, 1)) {
                return `Força de erosão precisa ficar entre 0 e 1: ${cmd.forca}.`;
            }
            if (cmd.area !== undefined) {
                const erroArea = validarListaPontos(cmd.area, tam, 'area', 3);
                if (erroArea) return erroArea;
            }
            return null;
        }

        case 'tom': {
            if (typeof cmd.regiao !== 'string' || !cmd.regiao.trim()) {
                return 'Informe o código da região em "tom".';
            }
            const reg = mapa.regioes.find((r) => r.codigo === cmd.regiao);
            if (!reg) return `Região "${cmd.regiao}" não encontrada.`;
            if (reg.trancada) return `A região ${reg.codigo} está trancada.`;
            if (!corHexValida(cmd.cor)) return `Cor inválida (use #rrggbb): ${cmd.cor}.`;
            if (!numeroValido(cmd.forca, 0, 1)) return `Força do tom precisa ficar entre 0 e 1: ${cmd.forca}.`;
            return null;
        }

        case 'base': {
            if (!TIPOS_BASE[cmd.tipo]) return `Tipo de base desconhecido: "${cmd.tipo}".`;
            if (!Number.isInteger(cmd.semente) || cmd.semente < 0 || cmd.semente > 9999999) {
                return `Semente inválida: ${cmd.semente}.`;
            }
            return null;
        }

        default:
            return `Operação desconhecida ou ainda não ativa neste bloco: "${cmd.op}".`;
    }
}

/**
 * Cria a função única executar(listaDeComandos) vinculada ao mapa, histórico e Web Worker.
 */
export function criarExecutor(mapa, aoAlterarMapa, historico = null, aoSolicitarWorker = null) {
    return function executar(listaDeComandos) {
        if (!Array.isArray(listaDeComandos)) {
            return {
                ok: false,
                aplicados: 0,
                recusados: [{ indice: -1, comando: listaDeComandos, motivo: 'A lista de comandos precisa ser um array.' }],
            };
        }

        let aplicados = 0;
        let reconstrucaoTotal = false;
        let areaAlterada = null;
        let pediuWorkerRegioes = false;
        let codigoRegiaoUnica = null;
        let multiplosAlvos = false;
        let pediuWorkerEstilo = false;
        let marMudou = false;
        const erosoes = [];
        const recusados = [];

        const temPincel = listaDeComandos.some((c) => c && c.op === 'pincel');
        const abriuPassoAuto = Boolean(historico && temPincel && !historico.estaEmPasso());
        if (abriuPassoAuto) {
            historico.iniciarPasso(mapa, 'Escultura');
        }
        const aoAntes = historico ? historico.registrarArea : null;

        for (let i = 0; i < listaDeComandos.length; i++) {
            const cmd = listaDeComandos[i];
            const motivo = validarComando(cmd, mapa);
            if (motivo) {
                recusados.push({ indice: i, comando: cmd, motivo });
                continue;
            }

            if (cmd.op === 'pincel') {
                const area = aplicarComandoPincel(mapa, cmd, aoAntes);
                aplicados++;
                areaAlterada = unirArea(areaAlterada, area);
            } else if (cmd.op === 'neve') {
                const area = aplicarComandoNeve(mapa, cmd);
                aplicados++;
                areaAlterada = unirArea(areaAlterada, area);
            } else if (cmd.op === 'estilo') {
                mapa.estilo = cmd.nome;
                mapa.sementeEstilo = cmd.semente;
                mapa.tipoBase = cmd.nome;
                aplicados++;
                if (mapa.regioes.length > 0) {
                    pediuWorkerRegioes = true;
                    multiplosAlvos = true;
                } else {
                    pediuWorkerEstilo = true;
                }
            } else if (cmd.op === 'regiao') {
                const idx = mapa.regioes.findIndex((r) => r.codigo === cmd.codigo);
                const ant = idx >= 0 ? mapa.regioes[idx] : null;
                const soTranca = ant
                    && cmd.trancada !== undefined
                    && cmd.relevo === undefined
                    && cmd.rochas === undefined
                    && cmd.largura === undefined
                    && cmd.aspereza === undefined
                    && cmd.transicao === undefined
                    && cmd.semente === undefined
                    && cmd.area === undefined
                    && cmd.costeira === undefined
                    && cmd.bordaMar === undefined;

                const nova = {
                    codigo: cmd.codigo,
                    nome: cmd.nome !== undefined ? String(cmd.nome).slice(0, 32) : (ant?.nome || cmd.codigo),
                    area: cmd.area ? cmd.area.map((p) => [p[0], p[1]]) : ant.area,
                    relevo: cmd.relevo ?? ant?.relevo ?? 10,
                    rochas: cmd.rochas ?? ant?.rochas ?? 10,
                    largura: cmd.largura ?? ant?.largura ?? 10,
                    aspereza: cmd.aspereza ?? ant?.aspereza ?? 10,
                    transicao: cmd.transicao ?? ant?.transicao ?? 80,
                    semente: cmd.semente ?? ant?.semente ?? Math.floor(Math.random() * 99999),
                    costeira: cmd.costeira !== undefined ? Boolean(cmd.costeira) : Boolean(ant?.costeira),
                    bordaMar: cmd.bordaMar ?? ant?.bordaMar ?? 'praia',
                    direcaoCosta: cmd.direcaoCosta ?? ant?.direcaoCosta ?? 'sul',
                    trancada: cmd.trancada !== undefined ? Boolean(cmd.trancada) : Boolean(ant?.trancada),
                    cor: cmd.cor ?? ant?.cor ?? CORES_LISTA_REGIAO[mapa.regioes.length % CORES_LISTA_REGIAO.length],
                    tomCor: cmd.tomCor ?? ant?.tomCor ?? '#8b9376',
                    tomForca: cmd.tomForca ?? ant?.tomForca ?? 0,
                };

                if (idx >= 0) mapa.regioes[idx] = nova;
                else mapa.regioes.push(nova);

                aplicados++;
                if (!soTranca) {
                    const mudouGeometria = !ant
                        || cmd.area !== undefined
                        || (cmd.transicao !== undefined && cmd.transicao !== ant.transicao);
                    pediuWorkerRegioes = true;
                    if (mudouGeometria || (codigoRegiaoUnica && codigoRegiaoUnica !== nova.codigo)) {
                        multiplosAlvos = true;
                    } else {
                        codigoRegiaoUnica = nova.codigo;
                    }
                }
            } else if (cmd.op === 'apagar_regiao') {
                mapa.regioes = mapa.regioes.filter((r) => r.codigo !== cmd.codigo);
                delete mapa.pesosRegioes[cmd.codigo];
                aplicados++;
                pediuWorkerRegioes = true;
                multiplosAlvos = true;
            } else if (cmd.op === 'mar') {
                const nivelAnt = mapa.mar.nivel;
                mapa.mar.nivel = cmd.nivel;
                mapa.mar.ativo = cmd.ativo !== undefined ? Boolean(cmd.ativo) : true;
                aplicados++;
                marMudou = true;
                reconstrucaoTotal = true;
                if (nivelAnt !== mapa.mar.nivel && mapa.regioes.some((r) => r.costeira)) {
                    pediuWorkerRegioes = true;
                    multiplosAlvos = true;
                }
            } else if (cmd.op === 'tom') {
                const reg = mapa.regioes.find((r) => r.codigo === cmd.regiao);
                reg.tomCor = cmd.cor;
                reg.tomForca = cmd.forca;
                const bbox = calcularBboxPoligono(reg.area, (reg.transicao || 80) + 28, mapa.tamanho);
                recomputarTonsMapa(mapa, bbox);
                aplicados++;
                areaAlterada = unirArea(areaAlterada, bbox);
            } else if (cmd.op === 'erosao') {
                erosoes.push(cmd);
                aplicados++;
            } else if (cmd.op === 'base') {
                gerarBase(mapa, cmd.tipo, cmd.semente);
                aplicados++;
                reconstrucaoTotal = true;
            }
        }

        if (abriuPassoAuto) {
            historico.finalizarPasso(mapa);
        }

        if (aoAlterarMapa) {
            if (reconstrucaoTotal) {
                aoAlterarMapa(mapa, { tipo: 'total', marMudou });
            } else if (areaAlterada) {
                aoAlterarMapa(mapa, { tipo: 'parcial', area: areaAlterada, marMudou });
            } else if (aplicados > 0) {
                aoAlterarMapa(mapa, { tipo: 'meta', marMudou });
            }
        }

        if (aoSolicitarWorker) {
            if (pediuWorkerRegioes) {
                aoSolicitarWorker({
                    tipo: 'gerar_regioes',
                    codigoAlvo: multiplosAlvos ? null : codigoRegiaoUnica,
                });
            } else if (pediuWorkerEstilo) {
                aoSolicitarWorker({ tipo: 'estilo_global' });
            }
            for (const er of erosoes) {
                aoSolicitarWorker({
                    tipo: 'erosao_escultura',
                    modo: er.modo,
                    forca: er.forca,
                    area: er.area,
                });
            }
        }

        return { ok: recusados.length === 0, aplicados, recusados };
    };
}
