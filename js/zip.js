const TABELA_CRC = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    TABELA_CRC[i] = c >>> 0;
}

const encUtf8 = new TextEncoder();
const decUtf8 = new TextDecoder();

/** Calcula CRC-32 padrão (IEEE 802.3) usado por ZIP e PNG. */
export function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
        c = TABELA_CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function dataDosAtual() {
    const d = new Date();
    const ano = Math.max(1980, d.getFullYear()) - 1980;
    const dosData = (ano << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const dosHora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    return { dosData, dosHora };
}

async function comprimirDeflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined' || bytes.length < 64) return null;
    try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        const buf = await new Response(stream).arrayBuffer();
        const out = new Uint8Array(buf);
        return out.length < bytes.length ? out : null;
    } catch (_) {
        return null;
    }
}

async function descomprimirDeflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
        throw new Error('Este navegador não suporta descompressão deflate-raw.');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
}

/**
 * Gera um arquivo ZIP padrão em Uint8Array.
 * arquivos: [{ nome: string, dados: Uint8Array | string, comprimir?: boolean }]
 */
export async function criarZip(arquivos) {
    const { dosData, dosHora } = dataDosAtual();
    const entradas = [];
    let tamanhoLocais = 0;
    let tamanhoCD = 0;

    for (let i = 0; i < arquivos.length; i++) {
        const item = arquivos[i];
        const nomeBytes = encUtf8.encode(item.nome);
        const bruto = typeof item.dados === 'string'
            ? encUtf8.encode(item.dados)
            : (item.dados instanceof Uint8Array ? item.dados : new Uint8Array(item.dados));

        const crc = crc32(bruto);
        let metodo = 0;
        let corpo = bruto;

        if (item.comprimir !== false) {
            const comp = await comprimirDeflateRaw(bruto);
            if (comp) {
                metodo = 8;
                corpo = comp;
            }
        }

        entradas.push({
            nomeBytes,
            brutoTam: bruto.length,
            corpo,
            metodo,
            crc,
            offset: tamanhoLocais,
        });

        tamanhoLocais += 30 + nomeBytes.length + corpo.length;
        tamanhoCD += 46 + nomeBytes.length;
    }

    const totalBytes = tamanhoLocais + tamanhoCD + 22;
    const saida = new Uint8Array(totalBytes);
    const view = new DataView(saida.buffer);

    let pos = 0;
    for (let i = 0; i < entradas.length; i++) {
        const e = entradas[i];
        view.setUint32(pos, 0x04034b50, true);
        view.setUint16(pos + 4, 20, true);
        view.setUint16(pos + 6, 0x0800, true); // UTF-8
        view.setUint16(pos + 8, e.metodo, true);
        view.setUint16(pos + 10, dosHora, true);
        view.setUint16(pos + 12, dosData, true);
        view.setUint32(pos + 14, e.crc, true);
        view.setUint32(pos + 18, e.corpo.length, true);
        view.setUint32(pos + 22, e.brutoTam, true);
        view.setUint16(pos + 26, e.nomeBytes.length, true);
        view.setUint16(pos + 28, 0, true);
        pos += 30;
        saida.set(e.nomeBytes, pos);
        pos += e.nomeBytes.length;
        saida.set(e.corpo, pos);
        pos += e.corpo.length;
    }

    const offsetCD = pos;
    for (let i = 0; i < entradas.length; i++) {
        const e = entradas[i];
        view.setUint32(pos, 0x02014b50, true);
        view.setUint16(pos + 4, 20, true);
        view.setUint16(pos + 6, 20, true);
        view.setUint16(pos + 8, 0x0800, true);
        view.setUint16(pos + 10, e.metodo, true);
        view.setUint16(pos + 12, dosHora, true);
        view.setUint16(pos + 14, dosData, true);
        view.setUint32(pos + 16, e.crc, true);
        view.setUint32(pos + 20, e.corpo.length, true);
        view.setUint32(pos + 24, e.brutoTam, true);
        view.setUint16(pos + 28, e.nomeBytes.length, true);
        view.setUint16(pos + 30, 0, true);
        view.setUint16(pos + 32, 0, true);
        view.setUint16(pos + 34, 0, true);
        view.setUint16(pos + 36, 0, true);
        view.setUint32(pos + 38, 0, true);
        view.setUint32(pos + 42, e.offset, true);
        pos += 46;
        saida.set(e.nomeBytes, pos);
        pos += e.nomeBytes.length;
    }

    view.setUint32(pos, 0x06054b50, true);
    view.setUint16(pos + 4, 0, true);
    view.setUint16(pos + 6, 0, true);
    view.setUint16(pos + 8, entradas.length, true);
    view.setUint16(pos + 10, entradas.length, true);
    view.setUint32(pos + 12, tamanhoCD, true);
    view.setUint32(pos + 16, offsetCD, true);
    view.setUint16(pos + 20, 0, true);

    return saida;
}

/**
 * Lê um arquivo ZIP (STORE ou DEFLATE) e retorna Map<nome, Uint8Array>.
 */
export async function lerZip(entrada) {
    const bytes = entrada instanceof Uint8Array ? entrada : new Uint8Array(entrada);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Procura o End of Central Directory (assinatura 0x06054b50)
    let posEocd = -1;
    const minPos = Math.max(0, bytes.length - 65557);
    for (let p = bytes.length - 22; p >= minPos; p--) {
        if (view.getUint32(p, true) === 0x06054b50) {
            posEocd = p;
            break;
        }
    }
    if (posEocd < 0) {
        throw new Error('Arquivo ZIP inválido ou corrompido.');
    }

    const totalEntradas = view.getUint16(posEocd + 10, true);
    let posCD = view.getUint32(posEocd + 16, true);
    const resultado = new Map();

    for (let i = 0; i < totalEntradas; i++) {
        if (view.getUint32(posCD, true) !== 0x02014b50) {
            throw new Error('Cabeçalho do diretório ZIP inválido.');
        }
        const metodo = view.getUint16(posCD + 10, true);
        const crcEsperado = view.getUint32(posCD + 16, true);
        const compTam = view.getUint32(posCD + 20, true);
        const nomeTam = view.getUint16(posCD + 28, true);
        const extraTam = view.getUint16(posCD + 30, true);
        const comentTam = view.getUint16(posCD + 32, true);
        const offsetLocal = view.getUint32(posCD + 42, true);

        const nome = decUtf8.decode(bytes.subarray(posCD + 46, posCD + 46 + nomeTam));
        posCD += 46 + nomeTam + extraTam + comentTam;

        if (view.getUint32(offsetLocal, true) !== 0x04034b50) {
            throw new Error(`Entrada "${nome}" corrompida no ZIP.`);
        }
        const localNomeTam = view.getUint16(offsetLocal + 26, true);
        const localExtraTam = view.getUint16(offsetLocal + 28, true);
        const inicioDados = offsetLocal + 30 + localNomeTam + localExtraTam;
        const fatia = bytes.subarray(inicioDados, inicioDados + compTam);

        let dados;
        if (metodo === 0) {
            dados = new Uint8Array(fatia);
        } else if (metodo === 8) {
            dados = await descomprimirDeflateRaw(fatia);
        } else {
            throw new Error(`Método de compressão ZIP não suportado (${metodo}) em "${nome}".`);
        }

        if (crc32(dados) !== crcEsperado) {
            throw new Error(`Falha na conferência de integridade (CRC) de "${nome}".`);
        }

        resultado.set(nome, dados);
    }

    return resultado;
}
