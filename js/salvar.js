const NOME_DB = 'forja_mapa_db';
const VERSAO_DB = 1;
const STORE = 'estado';
const CHAVE_ATUAL = 'mapa_atual';

function abrirDB() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
            resolve(null);
            return;
        }
        const req = indexedDB.open(NOME_DB, VERSAO_DB);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE)) {
                db.createObjectStore(STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function empacotarMapa(mapa, cameraInfo) {
    return {
        versaoFormato: 2,
        salvoEm: Date.now(),
        tamanho: mapa.tamanho,
        minAltura: mapa.minAltura,
        maxAltura: mapa.maxAltura,
        estilo: mapa.estilo,
        sementeEstilo: mapa.sementeEstilo,
        tipoBase: mapa.tipoBase,
        semente: mapa.semente,
        mar: { ativo: Boolean(mapa.mar.ativo), nivel: mapa.mar.nivel },
        regioes: mapa.regioes.map((r) => ({ ...r, area: r.area.map((p) => [p[0], p[1]]) })),
        bonecos: (mapa.bonecos || []).map((b) => ({ x: b.x, z: b.z })),
        camera: cameraInfo || null,
        base: new Float32Array(mapa.base),
        escultura: new Float32Array(mapa.escultura),
        assentamento: new Float32Array(mapa.assentamento),
        neve: new Float32Array(mapa.neve),
        sedimento: new Float32Array(mapa.sedimento),
        rochaMapa: new Uint8Array(mapa.rochaMapa),
    };
}

/**
 * Gerenciador de salvamento automático local em IndexedDB.
 */
export function criarSalvamento(aoMudarStatus) {
    let timer = null;
    let salvando = false;
    let pendente = null;

    async function gravarRegistro(registro) {
        try {
            const db = await abrirDB();
            if (!db) return false;
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE, 'readwrite');
                tx.objectStore(STORE).put(registro, CHAVE_ATUAL);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            db.close();
            if (aoMudarStatus) aoMudarStatus('salvo');
            return true;
        } catch (_) {
            if (aoMudarStatus) aoMudarStatus('erro');
            return false;
        }
    }

    async function salvarAgora(mapa, cameraInfo) {
        clearTimeout(timer);
        timer = null;
        const pacote = empacotarMapa(mapa, cameraInfo);
        if (salvando) {
            pendente = pacote;
            return;
        }
        salvando = true;
        if (aoMudarStatus) aoMudarStatus('salvando');
        await gravarRegistro(pacote);
        salvando = false;
        if (pendente) {
            const prox = pendente;
            pendente = null;
            salvando = true;
            await gravarRegistro(prox);
            salvando = false;
        }
    }

    function agendar(mapa, obterCameraInfo, atrasoMs = 2200) {
        clearTimeout(timer);
        if (aoMudarStatus) aoMudarStatus('pendente');
        timer = setTimeout(() => {
            const cam = obterCameraInfo ? obterCameraInfo() : null;
            salvarAgora(mapa, cam);
        }, atrasoMs);
    }

    async function carregar() {
        try {
            const db = await abrirDB();
            if (!db) return null;
            const dados = await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE, 'readonly');
                const req = tx.objectStore(STORE).get(CHAVE_ATUAL);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            });
            db.close();
            return dados;
        } catch (_) {
            return null;
        }
    }

    async function limpar() {
        try {
            const db = await abrirDB();
            if (!db) return;
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE, 'readwrite');
                tx.objectStore(STORE).delete(CHAVE_ATUAL);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            db.close();
        } catch (_) {}
    }

    return { agendar, salvarAgora, carregar, limpar };
}
