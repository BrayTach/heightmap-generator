const TILE = 32;

/**
 * Gerenciador de Desfazer e Refazer por recortes (guarda só o pedaço que mudou).
 * Suporta pinceladas contínuas (apertar -> arrastar -> soltar = 1 passo).
 */
export function criarHistorico(maxPassos = 40) {
    const pilhaDesfazer = [];
    const pilhaRefazer = [];
    let passoAtivo = null;

    function recalcularArea(mapa, x0, z0, x1, z1) {
        const { base, escultura, assentamento, final, minAltura, maxAltura, tamanho } = mapa;
        for (let z = z0; z <= z1; z++) {
            const lin = z * tamanho;
            for (let x = x0; x <= x1; x++) {
                const i = lin + x;
                const h = base[i] + escultura[i] + assentamento[i];
                final[i] = h < minAltura ? minAltura : (h > maxAltura ? maxAltura : h);
            }
        }
    }

    function iniciarPasso(mapa, descricao = 'Escultura') {
        if (passoAtivo) return false;
        passoAtivo = {
            descricao,
            tamanho: mapa.tamanho,
            x0: Infinity,
            z0: Infinity,
            x1: -Infinity,
            z1: -Infinity,
            tilesAntes: new Map(),
        };
        return true;
    }

    /** Salva apenas os quadrados 32x32 ainda não fotografados antes de alterar a escultura. */
    function registrarArea(mapa, x0, z0, x1, z1) {
        if (!passoAtivo) return;
        const tam = mapa.tamanho;
        const lim = tam - 1;
        const ax0 = Math.max(0, Math.min(lim, x0));
        const az0 = Math.max(0, Math.min(lim, z0));
        const ax1 = Math.max(0, Math.min(lim, x1));
        const az1 = Math.max(0, Math.min(lim, z1));

        if (ax0 < passoAtivo.x0) passoAtivo.x0 = ax0;
        if (az0 < passoAtivo.z0) passoAtivo.z0 = az0;
        if (ax1 > passoAtivo.x1) passoAtivo.x1 = ax1;
        if (az1 > passoAtivo.z1) passoAtivo.z1 = az1;

        const tx0 = Math.floor(ax0 / TILE);
        const tz0 = Math.floor(az0 / TILE);
        const tx1 = Math.floor(ax1 / TILE);
        const tz1 = Math.floor(az1 / TILE);

        for (let tz = tz0; tz <= tz1; tz++) {
            const zIni = tz * TILE;
            const zFim = Math.min(tam, zIni + TILE);
            for (let tx = tx0; tx <= tx1; tx++) {
                const chave = (tz << 12) | tx;
                if (passoAtivo.tilesAntes.has(chave)) continue;

                const xIni = tx * TILE;
                const xFim = Math.min(tam, xIni + TILE);
                const w = xFim - xIni;
                const h = zFim - zIni;
                const copia = new Float32Array(w * h);

                for (let z = 0; z < h; z++) {
                    const src = (zIni + z) * tam + xIni;
                    copia.set(mapa.escultura.subarray(src, src + w), z * w);
                }

                passoAtivo.tilesAntes.set(chave, { xIni, zIni, w, dados: copia });
            }
        }
    }

    /** Fecha o passo atual e compacta apenas o retângulo exato que mudou. */
    function finalizarPasso(mapa) {
        if (!passoAtivo) return false;
        const p = passoAtivo;
        passoAtivo = null;

        if (p.x0 > p.x1 || p.z0 > p.z1 || p.tamanho !== mapa.tamanho) {
            return false;
        }

        const tam = mapa.tamanho;
        const largura = p.x1 - p.x0 + 1;
        const altura = p.z1 - p.z0 + 1;
        const antes = new Float32Array(largura * altura);
        const depois = new Float32Array(largura * altura);

        let mudou = false;

        for (let z = p.z0; z <= p.z1; z++) {
            const tz = Math.floor(z / TILE);
            const linMapa = z * tam;
            const linPatch = (z - p.z0) * largura;

            for (let x = p.x0; x <= p.x1; x++) {
                const tx = Math.floor(x / TILE);
                const tile = p.tilesAntes.get((tz << 12) | tx);
                const iMapa = linMapa + x;
                const iPatch = linPatch + (x - p.x0);

                const valDepois = mapa.escultura[iMapa];
                const valAntes = tile
                    ? tile.dados[(z - tile.zIni) * tile.w + (x - tile.xIni)]
                    : valDepois;

                antes[iPatch] = valAntes;
                depois[iPatch] = valDepois;
                if (Math.abs(valDepois - valAntes) > 1e-5) mudou = true;
            }
        }

        if (!mudou) return false;

        pilhaDesfazer.push({
            descricao: p.descricao,
            x0: p.x0,
            z0: p.z0,
            largura,
            altura,
            antes,
            depois,
        });

        if (pilhaDesfazer.length > maxPassos) {
            pilhaDesfazer.shift();
        }
        pilhaRefazer.length = 0;
        return true;
    }

    function aplicarRecorte(mapa, patch, valores) {
        const tam = mapa.tamanho;
        for (let rz = 0; rz < patch.altura; rz++) {
            const dst = (patch.z0 + rz) * tam + patch.x0;
            const src = rz * patch.largura;
            mapa.escultura.set(valores.subarray(src, src + patch.largura), dst);
        }
        const x1 = patch.x0 + patch.largura - 1;
        const z1 = patch.z0 + patch.altura - 1;
        recalcularArea(mapa, patch.x0, patch.z0, x1, z1);
        return { x0: patch.x0, z0: patch.z0, x1, z1 };
    }

    function desfazer(mapa) {
        if (passoAtivo) finalizarPasso(mapa);
        if (pilhaDesfazer.length === 0) return null;

        const patch = pilhaDesfazer.pop();
        const area = aplicarRecorte(mapa, patch, patch.antes);
        pilhaRefazer.push(patch);
        return { descricao: patch.descricao, area };
    }

    function refazer(mapa) {
        if (passoAtivo) finalizarPasso(mapa);
        if (pilhaRefazer.length === 0) return null;

        const patch = pilhaRefazer.pop();
        const area = aplicarRecorte(mapa, patch, patch.depois);
        pilhaDesfazer.push(patch);
        return { descricao: patch.descricao, area };
    }

    function limpar() {
        passoAtivo = null;
        pilhaDesfazer.length = 0;
        pilhaRefazer.length = 0;
    }

    return {
        iniciarPasso,
        registrarArea,
        finalizarPasso,
        desfazer,
        refazer,
        limpar,
        estaEmPasso: () => passoAtivo !== null,
        podeDesfazer: () => pilhaDesfazer.length > 0,
        podeRefazer: () => pilhaRefazer.length > 0,
        totalDesfazer: () => pilhaDesfazer.length,
        totalRefazer: () => pilhaRefazer.length,
    };
}
