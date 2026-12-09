/**
 * Segmentos-alvo → CNAEs (subclasse, 7 dígitos) e tags do OpenStreetMap.
 * A carga da Receita confere cada CNAE contra o arquivo oficial Cnaes.zip e aborta se algum não existir,
 * então um código errado aqui não passa despercebido.
 */
export interface Segmento {
  id: string;
  nome: string;
  cnaes: string[];
  /** Filtros Overpass (chave=valor) para montar o catálogo de POIs do segmento. */
  osm: string[];
  /** Palavras que costumam compor o nome/domínio (ajudam a gerar domínios candidatos). */
  palavras: string[];
  /** Agrupa os segmentos na seleção da nova busca. */
  grupo: GrupoSegmento;
}

export type GrupoSegmento = 'Empresas' | 'Lojistas' | 'Autônomos';

type SemGrupo = Omit<Segmento, 'grupo'>;
const comGrupo = (grupo: GrupoSegmento, lista: SemGrupo[]): Segmento[] => lista.map((s) => ({ ...s, grupo }));

const EMPRESAS: SemGrupo[] = [
  { id: 'clinica_odontologica', nome: 'Clínicas odontológicas', cnaes: ['8630504'],
    osm: ['amenity=dentist', 'healthcare=dentist'], palavras: ['odonto', 'odontologia', 'clinica', 'dental'] },
  { id: 'clinica_medica', nome: 'Clínicas médicas', cnaes: ['8630501', '8630502', '8630503'],
    osm: ['amenity=clinic', 'amenity=doctors', 'healthcare=clinic', 'healthcare=doctor'], palavras: ['clinica', 'medica', 'saude'] },
  { id: 'academia', nome: 'Academias', cnaes: ['9313100'],
    osm: ['leisure=fitness_centre', 'leisure=sports_centre'], palavras: ['academia', 'fitness', 'crossfit', 'studio'] },
  { id: 'restaurante', nome: 'Restaurantes e lanchonetes', cnaes: ['5611201', '5611203'],
    osm: ['amenity=restaurant', 'amenity=fast_food', 'amenity=cafe'], palavras: ['restaurante', 'bistro', 'lanchonete'] },
  { id: 'beleza', nome: 'Barbearias e salões de beleza', cnaes: ['9602501', '9602502'],
    osm: ['shop=hairdresser', 'shop=beauty'], palavras: ['barbearia', 'salao', 'studio', 'beauty', 'estetica'] },
  { id: 'oficina_mecanica', nome: 'Oficinas mecânicas', cnaes: ['4520001'],
    osm: ['shop=car_repair'], palavras: ['auto', 'oficina', 'mecanica', 'center'] },
  { id: 'construcao_civil', nome: 'Construção civil', cnaes: ['4120400'],
    osm: ['office=construction_company', 'craft=builder'], palavras: ['construtora', 'construcoes', 'engenharia'] },
  { id: 'imobiliaria', nome: 'Imobiliárias', cnaes: ['6821801', '6821802'],
    osm: ['office=estate_agent'], palavras: ['imoveis', 'imobiliaria'] },
  { id: 'contabilidade', nome: 'Escritórios de contabilidade', cnaes: ['6920601'],
    osm: ['office=accountant'], palavras: ['contabil', 'contabilidade', 'contadores'] },
];

/** Lojistas (varejo local) */
const LOJISTAS: SemGrupo[] = [
  { id: 'loja_celular', nome: 'Lojas de celular e assistência técnica', cnaes: ['4752100', '9512600'],
    osm: ['shop=mobile_phone', 'craft=electronics_repair', 'shop=electronics_repair'], palavras: ['cell', 'celular', 'celulares', 'phone', 'iphone', 'smart', 'assistencia', 'tech'] },
  { id: 'loja_roupas', nome: 'Lojas de roupas', cnaes: ['4781400'],
    osm: ['shop=clothes', 'shop=boutique'], palavras: ['moda', 'modas', 'store', 'boutique', 'fashion', 'roupas'] },
  { id: 'otica', nome: 'Óticas', cnaes: ['4774100'],
    osm: ['shop=optician'], palavras: ['otica', 'oticas', 'optica', 'visao', 'oculos'] },
  { id: 'pet_shop', nome: 'Pet shops', cnaes: ['4789004'],
    osm: ['shop=pet'], palavras: ['pet', 'petshop', 'pets', 'animal'] },
  { id: 'loja_informatica', nome: 'Lojas de informática', cnaes: ['4751201'],
    osm: ['shop=computer'], palavras: ['informatica', 'tech', 'computadores', 'info', 'notebook'] },
  { id: 'loja_moveis', nome: 'Lojas de móveis', cnaes: ['4754701'],
    osm: ['shop=furniture'], palavras: ['moveis', 'decor', 'casa', 'planejados'] },
  { id: 'loja_cosmeticos', nome: 'Lojas de cosméticos e perfumaria', cnaes: ['4772500'],
    osm: ['shop=cosmetics', 'shop=perfumery'], palavras: ['cosmeticos', 'perfumaria', 'beauty', 'make', 'perfumes'] },
];

/**
 * Autônomos: prestadores de serviço por conta própria (quase sempre MEI). Cada área é um segmento próprio,
 * com os CNAEs que o MEI dessa profissão costuma usar. Áreas sem tag do OSM ficam com osm vazio (V2 não se aplica).
 */
const AUTONOMOS: SemGrupo[] = [
  { id: 'aut_ar_condicionado', nome: 'Técnicos de ar-condicionado e refrigeração', cnaes: ['4322302', '3314707'],
    osm: ['craft=hvac'], palavras: ['ar', 'refrigeracao', 'climatizacao', 'clima', 'frio', 'split', 'arcondicionado'] },
  { id: 'aut_eletricista', nome: 'Eletricistas', cnaes: ['4321500'],
    osm: ['craft=electrician'], palavras: ['eletrica', 'eletricista', 'instalacoes', 'energia', 'eletro'] },
  { id: 'aut_encanador', nome: 'Encanadores e bombeiros hidráulicos', cnaes: ['4322301'],
    osm: ['craft=plumber'], palavras: ['hidraulica', 'encanador', 'desentupidora', 'instalacoes', 'gas'] },
  { id: 'aut_pintor', nome: 'Pintores', cnaes: ['4330404'],
    osm: ['craft=painter'], palavras: ['pintura', 'pinturas', 'pintor', 'cores'] },
  { id: 'aut_pedreiro', nome: 'Pedreiros e reformas', cnaes: ['4399103', '4330405'],
    osm: ['craft=builder', 'craft=tiler'], palavras: ['reformas', 'reforma', 'obras', 'construcoes', 'pisos', 'revestimentos'] },
  { id: 'aut_gesseiro', nome: 'Gesso e drywall', cnaes: ['4330403'],
    osm: ['craft=plasterer'], palavras: ['gesso', 'drywall', 'sanca', 'forro', 'gesseiro'] },
  { id: 'aut_marceneiro', nome: 'Marceneiros e montadores de móveis', cnaes: ['3101200', '3329501', '4330402'],
    osm: ['craft=carpenter', 'craft=cabinet_maker'], palavras: ['marcenaria', 'moveis', 'planejados', 'montagem', 'madeira'] },
  { id: 'aut_serralheiro', nome: 'Serralheiros', cnaes: ['2542000', '2512800'],
    osm: ['craft=metal_construction'], palavras: ['serralheria', 'serralheiro', 'metal', 'portoes', 'esquadrias'] },
  { id: 'aut_diarista', nome: 'Diaristas e serviços de limpeza', cnaes: ['8121400', '9700500'],
    osm: [], palavras: ['limpeza', 'clean', 'faxina', 'diarista', 'servicos'] },
  { id: 'aut_jardineiro', nome: 'Jardineiros e paisagistas', cnaes: ['8130300'],
    osm: ['craft=gardener'], palavras: ['jardinagem', 'jardim', 'paisagismo', 'verde', 'garden'] },
  { id: 'aut_dedetizacao', nome: 'Dedetização e controle de pragas', cnaes: ['8122200'],
    osm: [], palavras: ['dedetizadora', 'dedetizacao', 'pragas', 'cupim', 'desinsetizacao'] },
  { id: 'aut_chaveiro', nome: 'Chaveiros', cnaes: ['9529102'],
    osm: ['shop=locksmith', 'craft=locksmith'], palavras: ['chaveiro', 'chaves', 'fechaduras', 'chave'] },
  { id: 'aut_eletrodomesticos', nome: 'Técnicos de eletrodomésticos', cnaes: ['9521500'],
    osm: ['craft=electronics_repair'], palavras: ['assistencia', 'tecnica', 'eletro', 'conserto', 'refrigeracao', 'lavadoras'] },
  { id: 'aut_informatica', nome: 'Técnicos de informática', cnaes: ['9511800'],
    osm: [], palavras: ['informatica', 'tech', 'computadores', 'notebook', 'suporte', 'ti'] },
  { id: 'aut_fotografo', nome: 'Fotógrafos e filmagem de eventos', cnaes: ['7420001', '7420004'],
    osm: ['craft=photographer'], palavras: ['foto', 'fotografia', 'fotos', 'studio', 'filmes', 'producoes'] },
  { id: 'aut_personal', nome: 'Personal trainers e aulas de esporte', cnaes: ['8591100'],
    osm: [], palavras: ['personal', 'treino', 'fit', 'esportes', 'trainer'] },
  { id: 'aut_costureira', nome: 'Costureiras e ajustes de roupa', cnaes: ['1412602'],
    osm: ['craft=dressmaker', 'craft=tailor'], palavras: ['costura', 'atelie', 'ajustes', 'confeccoes', 'moda'] },
  { id: 'aut_marmitas', nome: 'Marmitas, bolos e doces sob encomenda', cnaes: ['5620104'],
    osm: [], palavras: ['marmitas', 'marmitex', 'bolos', 'doces', 'delicias', 'cozinha', 'quentinhas'] },
  { id: 'aut_frete', nome: 'Fretes e mudanças', cnaes: ['4930201', '4930204'],
    osm: [], palavras: ['fretes', 'frete', 'mudancas', 'transportes', 'carretos'] },
  { id: 'aut_mecanico_moto', nome: 'Mecânicos de moto', cnaes: ['4543900'],
    osm: ['shop=motorcycle_repair'], palavras: ['motos', 'moto', 'motopecas', 'oficina', 'mecanica'] },
  { id: 'aut_lava_jato', nome: 'Lava-jatos e estética automotiva', cnaes: ['4520005'],
    osm: ['amenity=car_wash'], palavras: ['lava', 'jato', 'car', 'wash', 'estetica', 'automotiva'] },
  { id: 'aut_cuidador', nome: 'Cuidadores de idosos e home care', cnaes: ['8712300'],
    osm: [], palavras: ['cuidadores', 'cuidar', 'home', 'care', 'idosos', 'saude'] },
];

export const SEGMENTOS: Segmento[] = [
  ...comGrupo('Empresas', EMPRESAS),
  ...comGrupo('Lojistas', LOJISTAS),
  ...comGrupo('Autônomos', AUTONOMOS),
];

export function segmentoPorId(id: string): Segmento | undefined {
  return SEGMENTOS.find((s) => s.id === id);
}

export function segmentoPorCnae(cnae: string): Segmento | undefined {
  return SEGMENTOS.find((s) => s.cnaes.includes(cnae));
}

export const TODOS_CNAES_ALVO = [...new Set(SEGMENTOS.flatMap((s) => s.cnaes))];
