import { TIPOS_BASE, gerarBase } from './mapa.js';
import { aplicarComandoPincel } from './pinceis.js';

const MODOS_PINCEL = ['subir', 'descer', 'alisar', 'nivelar', 'penhasco', 'ondular'];
const MODOS_EROSAO = ['agua', 'encosta'];

function numeroValido(v, min, max) {
    return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function validarListaPontos(lista, tamanho, nomeCampo) {
    if (!Array.isArray(lista) || lista.length === 0) {
        return `Campo "${nomeCampo}" precisa ter pelo menos um ponto [x, z].`;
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
            const erroPts = validarListaPontos(cmd.pontos, tam, 'pontos');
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

        case 'base': {
            if (!TIPOS_BASE[cmd.tipo]) {
                return `Tipo de base desconhecido: "${cmd.tipo}".`;
            }
            if (!Number.isInteger(cmd.semente) || cmd.semente < 0 || cmd.semente > 9999999) {
                return `Semente inválida: ${cmd.semente}.`;
            }
            return null;
        }

        case 'tipo': {
            if (!TIPOS_BASE[cmd.tipo]) {
                return `Tipo de terreno desconhecido: "${cmd.tipo}".`;
            }
            const erroArea = validarListaPontos(cmd.area, tam, 'area');
            if (erroArea) return erroArea;
            if (!numeroValido(cmd.transicao, 0, 200)) {
                return `Transição fora do limite (0 a 200 m): ${cmd.transicao}.`;
            }
            return null;
        }

        case 'neve': {
            if (!numeroValido(cmd.nivel, 0, 1)) {
                return `Nível de neve precisa ficar entre 0 e 1: ${cmd.nivel}.`;
            }
            const erroArea = validarListaPontos(cmd.area, tam, 'area');
            if (erroArea) return erroArea;
            if (!numeroValido(cmd.transicao, 0, 200)) {
                return `Transição fora do limite (0 a 200 m): ${cmd.transicao}.`;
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
                const erroArea = validarListaPontos(cmd.area, tam, 'area');
                if (erroArea) return erroArea;
            }
            return null;
        }

        case 'marcador': {
            if (!cmd.ficha || typeof cmd.ficha !== 'object') {
                return 'Comando "marcador" precisa do objeto "ficha".';
            }
            if (cmd.ficha.x !== undefined && !numeroValido(cmd.ficha.x, 0, tam - 1)) {
                return `Posição X do marcador fora do mapa: ${cmd.ficha.x}.`;
            }
            if (cmd.ficha.z !== undefined && !numeroValido(cmd.ficha.z, 0, tam - 1)) {
                return `Posição Z do marcador fora do mapa: ${cmd.ficha.z}.`;
            }
            return null;
        }

        case 'apagar_marcador': {
            if (typeof cmd.codigo !== 'string' || !cmd.codigo.trim()) {
                return 'Informe o código do marcador para apagar.';
            }
            return null;
        }

        default:
            return `Operação desconhecida: "${cmd.op}".`;
    }
}

/**
 * Cria a função única executar(listaDeComandos) vinculada ao mapa e histórico.
 */
export function criarExecutor(mapa, aoAlterarMapa, historico = null) {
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

            if (cmd.op === 'base') {
                gerarBase(mapa, cmd.tipo, cmd.semente);
                aplicados++;
                reconstrucaoTotal = true;
            } else if (cmd.op === 'pincel') {
                const area = aplicarComandoPincel(mapa, cmd, aoAntes);
                aplicados++;
                if (area) {
                    if (!areaAlterada) {
                        areaAlterada = { ...area };
                    } else {
                        if (area.x0 < areaAlterada.x0) areaAlterada.x0 = area.x0;
                        if (area.z0 < areaAlterada.z0) areaAlterada.z0 = area.z0;
                        if (area.x1 > areaAlterada.x1) areaAlterada.x1 = area.x1;
                        if (area.z1 > areaAlterada.z1) areaAlterada.z1 = area.z1;
                    }
                }
            } else {
                recusados.push({
                    indice: i,
                    comando: cmd,
                    motivo: `A operação "${cmd.op}" entra nos próximos passos do Forja.`,
                });
            }
        }

        if (abriuPassoAuto) {
            historico.finalizarPasso(mapa);
        }

        if (aoAlterarMapa) {
            if (reconstrucaoTotal) {
                aoAlterarMapa(mapa, { tipo: 'total' });
            } else if (areaAlterada) {
                aoAlterarMapa(mapa, { tipo: 'parcial', area: areaAlterada });
            }
        }

        return { ok: recusados.length === 0, aplicados, recusados };
    };
}
