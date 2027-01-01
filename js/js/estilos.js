import { criarRuido2D, amostrarRuidoFbm } from './noise.js';

/**
 * Estilos de terreno do Forja.
 * Fácil de expandir: adicione novos estilos como chaves em ESTILOS.
 */
export const ESTILOS = {
    estepe_fria: {
        id: 'estepe_fria',
        nome: 'Estepe fria',
        descricao: 'Terreno frio, aberto e antigo, com ondulação larga, baixadas e afloramentos de rocha.',
        alturaBase: 14,          // elevação média natural acima do mar (metros)
        amplitudeBase: 36,       // amplitude padrão para relevo = 10 (metros)
        escalaGrande: 210,       // ondulação larga
        escalaMedia: 72,         // morros e baixadas médias
        escalaPequena: 19,       // detalhe de superfície
        cores: {
            chaoA: [0.36, 0.41, 0.30],      // capim frio seco-oliva
            chaoB: [0.46, 0.47, 0.34],      // pasto pálido da estepe
            baixada: [0.31, 0.32, 0.25],    // terra úmida / sedimento fino
            rocha: [0.40, 0.42, 0.44],      // ardósia / basalto frio
            rochaEscura: [0.27, 0.29, 0.32],
            praia: [0.64, 0.60, 0.50],      // cascalho / areia fria
            submerso: [0.18, 0.25, 0.29],   // fundo de água fria
            neve: [0.92, 0.95, 0.98],
        },
        ceu: 0x9ab8cc,
        neblina: 0x9ab8cc,
    },
};

export const MODELOS_PADRAO = [
    {
        id: 'encosta_pedregosa',
        nome: 'Encosta pedregosa',
        relevo: 14,
        rochas: 13,
        largura: 10,
        aspereza: 12,
        transicao: 80,
        costeira: false,
        bordaMar: 'praia',
        tomCor: '#7c848c',
        tomForca: 0,
    },
    {
        id: 'planicie',
        nome: 'Planície',
        relevo: 4,
        rochas: 4,
        largura: 13,
        aspereza: 6,
        transicao: 80,
        costeira: false,
        bordaMar: 'praia',
        tomCor: '#a89b6a',
        tomForca: 0,
    },
    {
        id: 'planicie_rochosa',
        nome: 'Planície rochosa',
        relevo: 4,
        rochas: 16,
        largura: 12,
        aspereza: 12,
        transicao: 80,
        costeira: false,
        bordaMar: 'praia',
        tomCor: '#7c848c',
        tomForca: 0,
    },
    {
        id: 'planicie_costeira',
        nome: 'Planície costeira',
        relevo: 2,
        rochas: 3,
        largura: 14,
        aspereza: 5,
        transicao: 85,
        costeira: true,
        bordaMar: 'praia',
        tomCor: '#d4c49a',
        tomForca: 0,
    },
];

export const TONS_PRONTOS = [
    { id: 'nenhum', nome: 'Natural', cor: '#8b9376', forca: 0 },
    { id: 'capim_seco', nome: 'Capim seco', cor: '#a89b6a', forca: 0.42 },
    { id: 'terra_escura', nome: 'Terra escura', cor: '#5c4a3a', forca: 0.45 },
    { id: 'cinza_frio', nome: 'Cinza frio', cor: '#7c848c', forca: 0.45 },
    { id: 'areia_clara', nome: 'Areia clara', cor: '#d4c49a', forca: 0.48 },
];

export const CORES_LISTA_REGIAO = [
    '#5ec28f', '#66b2ff', '#f0a65b', '#c68cff',
    '#e87474', '#5dd3d3', '#d4c46a', '#9eb86b',
];

export function hexParaRgb01(hex) {
    if (typeof hex !== 'string') return [0.5, 0.5, 0.5];
    const limpo = hex.replace('#', '');
    if (limpo.length !== 6) return [0.5, 0.5, 0.5];
    const n = parseInt(limpo, 16);
    if (Number.isNaN(n)) return [0.5, 0.5, 0.5];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function smoothstep(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
}

/**
 * Cria o amostrador determinístico (em metros reais, sem normalização global)
 * para um estilo + parâmetros de região. Mesma semente = terreno idêntico em qualquer aparelho.
 */
export function criarAmostradorEstilo(nomeEstilo, sementeEstilo, regiao, tamanhoMapa, nivelMar = 0) {
    const estilo = ESTILOS[nomeEstilo] || ESTILOS.estepe_fria;
    const sem = ((sementeEstilo | 0) * 31 + (regiao.semente | 0) * 9973) | 0;

    const rWarp = criarRuido2D(sem + 101);
    const rGrande = criarRuido2D(sem + 211);
    const rCalma = criarRuido2D(sem + 307);
    const rRocha = criarRuido2D(sem + 409);
    const rFino = criarRuido2D(sem + 521);

    const fRelevo = Math.max(0, Math.min(2, (regiao.relevo ?? 10) / 10));
    const fRochas = Math.max(0, Math.min(2, (regiao.rochas ?? 10) / 10));
    const fLargura = Math.max(0.35, Math.min(2.2, 0.4 + ((regiao.largura ?? 10) / 10) * 0.6));
    const fAspereza = Math.max(0, Math.min(2, (regiao.aspereza ?? 10) / 10));

    const escG = estilo.escalaGrande * fLargura;
    const escM = estilo.escalaMedia * fLargura;
    const escP = estilo.escalaPequena * (0.7 + fLargura * 0.3);

    // Parâmetros costeiros (se for planície costeira)
    const costeira = Boolean(regiao.costeira);
    const bordaMar = regiao.bordaMar || 'praia';
    const dirCosta = regiao.direcaoCosta || 'sul';

    let cMinX = 0, cMaxX = tamanhoMapa - 1, cMinZ = 0, cMaxZ = tamanhoMapa - 1;
    if (costeira && Array.isArray(regiao.area) && regiao.area.length >= 3) {
        cMinX = Infinity; cMaxX = -Infinity; cMinZ = Infinity; cMaxZ = -Infinity;
        for (let i = 0; i < regiao.area.length; i++) {
            const p = regiao.area[i];
            if (p[0] < cMinX) cMinX = p[0];
            if (p[0] > cMaxX) cMaxX = p[0];
            if (p[1] < cMinZ) cMinZ = p[1];
            if (p[1] > cMaxZ) cMaxZ = p[1];
        }
    }
    const spanX = Math.max(20, cMaxX - cMinX);
    const spanZ = Math.max(20, cMaxZ - cMinZ);

    return function amostrar(x, z) {
        // 1. Distorção de domínio: evita morrinhos redondos repetidos
        const wx = amostrarRuidoFbm(rWarp, x, z, escG * 0.95, 2, 0.5, 2.0) * (58 * fLargura);
        const wz = amostrarRuidoFbm(rWarp, x + 731, z - 419, escG * 0.95, 2, 0.5, 2.0) * (58 * fLargura);
        const px = x + wx;
        const pz = z + wz;

        // 2. Máscara de zonas calmas entre zonas agitadas
        const calmaBruta = amostrarRuidoFbm(rCalma, x, z, escG * 1.35, 2, 0.5, 2.0);
        const agitacao = 0.35 + 0.65 * smoothstep(-0.35, 0.45, calmaBruta);

        // 3. Ondulação larga, média e baixadas antigas
        const grande = amostrarRuidoFbm(rGrande, px, pz, escG, 3, 0.48, 2.1);
        const medio = amostrarRuidoFbm(rGrande, px + 1900, pz - 1200, escM, 3, 0.5, 2.2);

        // Assimetria natural (baixadas largas e cristas suaves/antigas)
        const baseOnda = grande * 0.72 + medio * 0.28 * agitacao;
        let h = estilo.alturaBase + baseOnda * estilo.amplitudeBase * fRelevo;

        // 4. Paredões / degraus geológicos ocasionais (quando relevo e aspereza permitem)
        if (fRelevo > 0.45) {
            const falha = rCalma(px / (escM * 1.4), pz / (escM * 1.4));
            const mascaraParedao = smoothstep(0.28, 0.68, falha);
            if (mascaraParedao > 0.01) {
                const degrau = Math.tanh(medio * 3.1) * 0.55;
                h += degrau * (12 * fRelevo) * mascaraParedao * (0.4 + 0.6 * fAspereza);
            }
        }

        // 5. Afloramentos de rocha independentes do relevo (permite chão plano cheio de rocha!)
        const cristaRocha = 1 - Math.abs(rRocha(px / (escM * 0.52), pz / (escM * 0.52)));
        const aglomerado = smoothstep(-0.15, 0.52, rRocha(x / (escM * 1.15) + 50, z / (escM * 1.15) - 50));
        const intensidadeRocha = Math.pow(Math.max(0, cristaRocha), 2.4) * aglomerado * fRochas;
        // Afloramentos sobem 0.5 a ~5m em planície rochosa e mais em encosta pedregosa
        const alturaAfloramento = intensidadeRocha * (2.6 + 3.2 * fRelevo) * (0.65 + 0.35 * fAspereza);
        h += alturaAfloramento;

        // 6. Aspereza de chão quebrado (alta frequência)
        const fino = amostrarRuidoFbm(rFino, x, z, escP, 3, 0.52, 2.25);
        h += fino * (2.2 * fAspereza * (0.35 + 0.65 * Math.max(fRelevo, fRochas * 0.6)));

        // 7. Planície costeira: desce aos poucos até o mar (praia ou barranco)
        if (costeira) {
            let u = 0;
            if (dirCosta === 'sul') u = (z - cMinZ) / spanZ;
            else if (dirCosta === 'norte') u = (cMaxZ - z) / spanZ;
            else if (dirCosta === 'leste') u = (x - cMinX) / spanX;
            else u = (cMaxX - x) / spanX;

            const ondaCosta = rWarp(x / 110 + 13, z / 110 - 17) * 0.12;
            const uc = Math.max(0, Math.min(1, u + ondaCosta));
            const hTerra = Math.max(nivelMar + 1.2, h * 0.55 + nivelMar + 2.5);

            if (bordaMar === 'barranco') {
                // Patamar firme acima do mar, depois barranco íngreme até a água
                const queda = smoothstep(0.58, 0.72, uc);
                const hPatamar = Math.max(nivelMar + 6.5, hTerra + 3.5);
                const hFundo = nivelMar - 5.5 - (uc - 0.72) * 8;
                h = hPatamar * (1 - queda) + Math.min(nivelMar - 1.5, hFundo) * queda;
            } else {
                // Praia: rampa suave descendo até cruzar o nível do mar
                const rampa = smoothstep(0.12, 0.94, uc);
                const hAlvo = (nivelMar + 9.5) * (1 - rampa) + (nivelMar - 7.5) * rampa;
                const relevoLocal = (h - estilo.alturaBase) * (1 - rampa * 0.8);
                h = hAlvo + relevoLocal * 0.45;
            }
        }

        const rocha = Math.max(0, Math.min(1, intensidadeRocha * 1.15 + aglomerado * fRochas * 0.22));
        return { altura: h, rocha };
    };
}
