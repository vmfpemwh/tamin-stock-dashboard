import { getSecUserAgent } from "@/lib/sec";

export interface GuruSeed {
  slug: string;
  name: string;
  firm_name: string;
  cik: string;
  style_tag: "Value" | "GARP" | "Concentrated" | "Activist" | "Growth" | "Macro";
  bio: string;
}

export const SUPERINVESTOR_SEEDS: GuruSeed[] = [
  {
    slug: "warren-buffett",
    name: "워렌 버핏 (Warren Buffett)",
    firm_name: "Berkshire Hathaway",
    cik: "0001067983",
    style_tag: "Value",
    bio: "경제적 해자와 장기 복리 가치투자의 대명사",
  },
  {
    slug: "bill-ackman",
    name: "빌 애크먼 (Bill Ackman)",
    firm_name: "Pershing Square Inc.",
    cik: "0002026053",
    style_tag: "Concentrated",
    bio: "8~15개 우량 독점 기업에 초집중 투자하는 퍼싱스퀘어 (2026 Q2부터 지주사 0002026053 공시)",
  },
  {
    slug: "terry-smith",
    name: "테리 스미스 (Terry Smith)",
    firm_name: "Fundsmith LLP",
    cik: "0001569205",
    style_tag: "GARP",
    bio: "높은 ROCE·단순한 사업 모델·장기 보유(Buy Good Companies, Don't Overpay, Do Nothing)",
  },
  {
    slug: "li-lu",
    name: "리루 (Li Lu)",
    firm_name: "Himalaya Capital Management",
    cik: "0001709323",
    style_tag: "Concentrated",
    bio: "찰리 멍거의 유일한 외부 펀드 매니저, 극단적 집중 가치투자",
  },
  {
    slug: "dev-kantesaria",
    name: "데브 칸테사리아 (Dev Kantesaria)",
    firm_name: "Valley Forge Capital",
    cik: "0001697868",
    style_tag: "Concentrated",
    bio: "신용평가사·결제망 등 예측 가능한 고ROIC 복리 기업 집중 보유",
  },
  {
    slug: "chuck-akre",
    name: "척 아크레 (Chuck Akre)",
    firm_name: "Akre Capital Management",
    cik: "0001112520",
    style_tag: "GARP",
    bio: "세 발 의자(사업의 질·경영진·재투자 활주로) 컴파운더 전략",
  },
  {
    slug: "seth-klarman",
    name: "세스 클라만 (Seth Klarman)",
    firm_name: "Baupost Group",
    cik: "0001061768",
    style_tag: "Value",
    bio: "안전마진(Margin of Safety) 저자, 하방 경직성 중시",
  },
  {
    slug: "pat-dorsey",
    name: "팻 도시 (Pat Dorsey)",
    firm_name: "Dorsey Asset Management",
    cik: "0001657335",
    style_tag: "Concentrated",
    bio: "경제적 해자(The Little Book That Builds Wealth) 저자, 소수 집중 투자",
  },
  {
    slug: "howard-marks",
    name: "하워드 막스 (Howard Marks)",
    firm_name: "Oaktree Capital Management",
    cik: "0000949509",
    style_tag: "Value",
    bio: "사이클과 리스크 관리 중심의 크레딧·가치투자 대가",
  },
  {
    slug: "david-tepper",
    name: "데이비드 테퍼 (David Tepper)",
    firm_name: "Appaloosa Management",
    cik: "0001656456",
    style_tag: "Value",
    bio: "역발상·저평가 대형주 및 특수상황 투자",
  },
  {
    slug: "stanley-druckenmiller",
    name: "스탠리 드러켄밀러 (Stanley Druckenmiller)",
    firm_name: "Duquesne Family Office",
    cik: "0001536411",
    style_tag: "Macro",
    bio: "매크로 사이클과 주도 성장 섹터를 결합한 전설적 트레이더",
  },
  {
    slug: "michael-burry",
    name: "마이클 버리 (Michael Burry)",
    firm_name: "Scion Asset Management",
    cik: "0001649339",
    style_tag: "Value",
    bio: "딥밸류 및 역발상 집중 베팅",
  },
  {
    slug: "mohnish-pabrai",
    name: "모니시 파브라이 (Mohnish Pabrai)",
    firm_name: "Dalal Street LLC",
    cik: "0001549575",
    style_tag: "Concentrated",
    bio: "단도 투자자 저자, 클로닝(Cloning)과 저위험 고수익 집중 투자",
  },
  {
    slug: "bill-gates",
    name: "빌 게이츠 재단 (Gates Foundation)",
    firm_name: "Gates Foundation Trust",
    cik: "0001166559",
    style_tag: "Value",
    bio: "마이클 라슨이 운용하는 장기 우량 산업·필수소비재 포트폴리오",
  },
  {
    slug: "francois-rochon",
    name: "프랑수아 로숑 (François Rochon)",
    firm_name: "Giverny Capital",
    cik: "0001641864",
    style_tag: "GARP",
    bio: "30년 장기 복리 트랙레코드의 퀄리티 가치투자",
  },
  {
    slug: "tom-gayner",
    name: "톰 게이너 (Tom Gayner)",
    firm_name: "Markel Group",
    cik: "0001096343",
    style_tag: "Value",
    bio: "제2의 버크셔로 불리는 마켈 그룹 CEO, 장기 우량 복리 가치투자",
  },
  {
    slug: "thomas-russo",
    name: "토마스 루소 (Thomas Russo)",
    firm_name: "Gardner Russo & Quinn",
    cik: "0000860643",
    style_tag: "Value",
    bio: "글로벌 소비재 브랜드의 장기 재투자 역량(Capacity to Suffer) 중시",
  },
  {
    slug: "chase-coleman",
    name: "체이스 콜먼 (Chase Coleman)",
    firm_name: "Tiger Global Management",
    cik: "0001167483",
    style_tag: "Growth",
    bio: "글로벌 테크·소프트웨어 성장주 중심 헤지펀드",
  },
  {
    slug: "daniel-loeb",
    name: "다니엘 로엡 (Daniel Loeb)",
    firm_name: "Third Point LLC",
    cik: "0001040273",
    style_tag: "Activist",
    bio: "기업 구조조정 및 지배구조 개선 중심의 이벤트 드리븐 행동주의",
  },
  {
    slug: "christopher-bloomstran",
    name: "크리스토퍼 블룸스트란 (C. Bloomstran)",
    firm_name: "Semper Augustus",
    cik: "0001115373",
    style_tag: "Value",
    bio: "연례 주주서한으로 유명한 정통 펀더멘털 가치투자 펀드",
  },
];

export interface Parsed13FHolding {
  cusip: string;
  issuerName: string;
  shares: number;
  valueUsd: number;
}

export interface Parsed13FFiling {
  accessionNumber: string;
  filedAt: string;
  periodEnd: string;
  holdings: Parsed13FHolding[];
  totalValueUsd: number;
}

// Well-known high-frequency CUSIPs (instant map without API roundtrip)
const KNOWN_CUSIP_TO_TICKER: Record<string, string> = {
  "037833100": "AAPL",
  "594918104": "MSFT",
  "023135106": "AMZN",
  "02079K305": "GOOGL",
  "02079K107": "GOOG",
  "30303M102": "META",
  "67066G104": "NVDA",
  "88160R101": "TSLA",
  "084670702": "BRK-B",
  "084670108": "BRK-A",
  "025816109": "AXP",
  "060505104": "BAC",
  "191216100": "KO",
  "166764100": "CVX",
  "674599105": "OXY",
  "615369105": "MCO",
  "57636Q104": "MA",
  "92826C839": "V",
  "78409V104": "SPGI",
  "303250104": "FICO",
  "22160K105": "COST",
  "872540109": "TJX",
  "00724F101": "ADBE",
  "461202103": "INTU",
  "169656105": "CMG",
  "76131D103": "QSR",
  "43300A203": "HLT",
  "44267D107": "HHH",
  "44267T102": "HHH",
  "11271J107": "BN",
  "812215200": "SEG",
  "42806J700": "HTZ",
  "H01301128": "ALC",
  "71535R106": "PSUS",
  "126408103": "CSX",
  "136375102": "CNI",
  "94106L109": "WM",
  "149123101": "CAT",
  "244199105": "DE",
  "931142103": "WMT",
  "278642103": "EBAY",
  "64110L106": "NFLX",
  "863667101": "SYK",
  "883556102": "TMO",
  "45168D104": "IDXX",
  "68389X105": "ORCL",
  "79466L302": "CRM",
  "81762P102": "NOW",
  "90353T100": "UBER",
  "009066101": "ABNB",
  "58733R102": "MELI",
  "09857L108": "BKNG",
  "22788C105": "CRWD",
  "874039100": "TSM",
  "01609W102": "BABA",
  "722304102": "PDD",
  "254687106": "DIS",
  "654106103": "NKE",
  "855244109": "SBUX",
  "580135101": "MCD",
  "718172109": "PM",
  "02209S103": "MO",
  "91324P102": "UNH",
  "532457108": "LLY",
  "478160104": "JNJ",
  "742718109": "PG",
  "46625H100": "JPM",
  "172967424": "C",
  "949746101": "WFC",
  "14040H105": "COF",
  "00507V109": "ATVI",
  "15135B101": "CVE",
  "67103H107": "ORLY",
  "053332102": "AZO",
  "216648501": "COO",
  "219350105": "GLW",
  "26875P101": "EOG",
  "30231G102": "XOM",
  "375558103": "GILD",
  "437076102": "HD",
  "548661107": "LOW",
  "500754106": "KHC",
  "517834107": "LVS",
  "23918K108": "DVA",
  "92343E102": "VRSN",
  "531229755": "LSXMK",
  "82968B103": "SIRI",
  "16119P108": "CHTR",
  "20030N101": "CMCSA",
  "502431109": "LHX",
  "03027X100": "AMT",
  "205887102": "CAG",
  "302130109": "EXPD",
  "747525103": "QCOM",
  "007903107": "AMD",
  "11135F101": "AVGO",
  "053015103": "ADP",
  "704326107": "PAYX",
  "871607107": "SNPS",
  "127387108": "CDNS",
  "58933Y105": "MRK",
  "00287Y109": "ABBV",
  "002824100": "ABT",
  "235851102": "DHR",
  "031162100": "AMGN",
  "252131107": "DXCM",
  "46120E602": "ISRG",
  "92532F100": "VRTX",
  "302491303": "FMC",
  "09062X103": "BIIB",
  "369604301": "GE",
  "75513E101": "RTX",
  "539830109": "LMT",
  "666807102": "NOC",
  "097023105": "BA",
  "438516106": "HON",
  "911312106": "UPS",
  "31428X106": "FDX",
  "907818108": "UNP",
  "655844108": "NSC",
  "81369Y605": "XLF",
  "78462F103": "SPY",
  "46090E103": "QQQ",
  "464287200": "IVV",
  "922908769": "VTI",
  "922908363": "VOO",
  "H1467J104": "CB",
  "G0403H108": "AON",
  "G1151C101": "ACN",
  "G5494J103": "LIN",
  "N07059210": "ASML",
  "G6518L108": "NVO",
  "670100205": "NVO",
  "833445109": "SNOW",
  "23804L103": "DDOG",
  "69608A108": "PLTR",
  "82509L107": "SHOP",
  "852234103": "XYZ",
  "70450Y103": "PYPL",
  "20825C104": "COP",
  "713448108": "PEP",
  "609207105": "MDLZ",
  "922475108": "VEEV",
  "042068205": "ARM",
  "670704105": "NVR",
  "526057104": "LEN",
  "23331A109": "DHI",
  "745867101": "PHM",
  "570535104": "MKL",
  "31620M106": "FIS",
  "337738108": "FI",
  "697435105": "PANW",
  "34959E109": "FTNT",
  "98980G102": "ZS",
  "90138F102": "TWLO",
  "595112103": "MU",
  "458140100": "INTC",
  "882508104": "TXN",
  "038222105": "AMAT",
  "512807108": "LRCX",
  "482480100": "KLAC",
  "194162103": "CL",
  "21036P108": "STZ",
  "12572Q105": "CME",
  "45866F104": "ICE",
  "631103108": "NDAQ",
  "617446448": "MS",
  "38141G104": "GS",
  "09247X101": "BLK",
  "09290D101": "BLK",
  "494368103": "KMB",
  "571748102": "MMC",
  "04621X108": "AJG",
  "743315103": "PGR",
  "020002101": "ALL",
  "89417E109": "TRV",
  "17275R102": "CSCO",
  "459200101": "IBM",
  "345370860": "F",
  "37045V100": "GM",
  "254709108": "DFS",
  "012653101": "ALB",
  "35671D857": "FCX",
  "651639106": "NEM",
  "032654105": "ADI",
  "679580100": "ODFL",
  "172908105": "CTAS",
  "22160N109": "CSGP",
  "92556V106": "VTRS",
  "42809H107": "HES",
  "501044101": "KR",
  "256677105": "DG",
  "256746108": "DLTR",
  "87612E106": "TGT",
  "099724106": "BWA",
  "125523100": "CI",
  "278865100": "ECL",
  "30161N101": "EXC",
  "88579Y101": "MMM",
  "816851109": "SRE",
  "237194105": "DRI",
  "988498101": "YUM",
  "25754A201": "DPZ",
  "74144T108": "TROW",
  "808513105": "SCHW",
  "45841N107": "IBKR",
  "316773100": "FITB",
  "902973304": "USB",
  "693475105": "PNC",
  "55261F104": "MTB",
  "001055102": "AFL",
  "14149Y108": "CAH",
  "58155Q103": "MCK",
  "03073E105": "COR",
  "42250P103": "WELL",
  "74340W103": "PLD",
  "29444U700": "EQIX",
  "22822V101": "CCI",
  "756109104": "O",
  "828806109": "SPG",
  "806857108": "SLB",
  "406216101": "HAL",
  "05722G100": "BKR",
  "682189105": "ON",
  "595017104": "MCHP",
  "670346105": "NUE",
  "81211K100": "SEE",
  "75886F107": "REGN",
  "585055106": "MDT",
  "101137107": "BSX",
  "28176E108": "EW",
  "110122108": "BMY",
  "717081103": "PFE",
  "00130H105": "AES",
  "65339F101": "NEE",
  "842587107": "SO",
  "26441C204": "DUK",
  "92343V104": "VZ",
  "00206R102": "T",
  "872590104": "TMUS",
  "01973R101": "ALL",
  "24703L202": "DELL",
  "40434L105": "HPQ",
  "42824C109": "HPE",
  "127097103": "CTRA",
  "25179M103": "DVN",
  "69351T106": "PPL",
  "30040W108": "ES",
  "49456B101": "KMI",
  "969457100": "WMB",
  "682680103": "OKE",
  "874054109": "TTWO",
  "285512109": "EA",
  "775711104": "ROL",
  "291011104": "EMR",
  "260003108": "DOV",
  "452308109": "ITW",
  "701094104": "PH",
  "773903109": "ROK",
  "891092108": "TTC",
  "311900104": "FAST",
  "384802104": "GWW",
  "62944T105": "NVR",
  "053484101": "AVB",
  "29476L107": "EQR",
  "109696104": "BURL",
  "778296103": "ROST",
  "550021109": "LULU",
  "243537107": "DECK",
  "90384S303": "ULTA",
  "12504L109": "CBRE",
  "573284106": "MLM",
  "929160109": "VMC",
  "824348106": "SHW",
  "693506107": "PPG",
  "009158106": "APD",
  "277432100": "EMN",
  "260557103": "DOW",
  "26614N102": "DD",
  "126650100": "CVS",
  "444859102": "HUM",
  "15135U109": "CNC",
  "285512109_2": "EA",
  "29084Q100": "EME",
  "12514G108": "CDW",
  "03743Q108": "APA",
  "22052L104": "CTVA",
  "040413106": "ANET",
  "040413205": "ANET",
  "88023U101": "TEM",
  "776696106": "ROP",
  "46266C105": "IQV",
  "00846U101": "A",
  "941848103": "WAT",
  "592688105": "MTD",
  "958102105": "WDC",
  "G7997R103": "STX",
  "456788108": "INFY",
  "89832Q109": "TFC",
  "29250N105": "ENB",
  "13645T100": "CP",
  "825690100": "SHW",
  "14448C104": "CARR",
  "68902V107": "OTIS",
  "G8994E103": "TT",
  "478375100": "JCI",
  "36266G107": "GEHC",
  "36828A101": "GEV",
  "934423104": "WBD",
  "69924R108": "PARA",
  "35137L105": "FOXA",
  "35137L204": "FOX",
  "65249B109": "NWSA",
  "65249B208": "NWS",
  "531229854": "FWONK",
  "531229870": "FWONA",
  "049468101": "TEAM",
  "98980L101": "ZM",
  "256163106": "DOCU",
  "679295105": "OKTA",
  "60937P106": "MDB",
  "18915M107": "NET",
  "443573100": "HUBS",
  "98138H101": "WDAY",
  "92537N108": "VRT",
  "339041105": "CPAY",
  "21871N101": "CPRT",
  "31847R102": "FAF",
  "30063P105": "EXAS",
  "88339J105": "TTD",
  "036752103": "ELV",
  "09061G101": "BMRN",
  "015271109": "ARE",
  "74460D109": "PSA",
  "30225T102": "EXR",
  "92939U106": "WEC",
  "025537101": "AEP",
  "25746U109": "D",
  "29364G103": "ETR",
  "337932107": "FE",
  "030420103": "AWK",
  "21037T109": "CEG",
  "92840M102": "VST",
  "629377508": "NRG",
  "893641100": "TDG",
  "422806109": "HEI",
  "422806208": "HEI-A",
  "88076W103": "TDC",
  "44107P104": "HST",
  "77543R102": "RBLX",
  "19260Q107": "COIN",
  "770700102": "HOOD",
  "00827B106": "AFRM",
  "83406F102": "SOFI",
  "670002401": "NU",
  "G6683N103": "NU",
  "81141R100": "SE",
  "22266T109": "CPNG",
  "056752108": "BIDU",
  "47215P106": "JD",
  "64110W102": "NTES",
  "44332N106": "HTHT",
  "90184L102": "TWTR",
  "83088M102": "SWKS",
  "74736K101": "QRVO",
  "880770102": "TER",
  "303075105": "FDS",
  "55354G100": "MSCI",
  "620076307": "MSI",
  "89400J107": "TRU",
  "294429105": "EFX",
  "92345Y106": "VRSK",
  "366651107": "IT",
  "023608102": "AEE",
  "037833100_2": "AAPL",
  "70959W103": "PAG",
  "05329W102": "AN",
  "536797103": "LAD",
  "146869102": "CVNA",
  "143130102": "KMX",
  "222070203": "COTY",
  "518439104": "EL",
  "285512109_3": "EA",
  "31620R303": "FNF",
  "075887109": "BDX",
  "071813109": "BAX",
  "98956P102": "ZBH",
  "440452100": "HRL",
  "902494103": "TSN",
  "134429109": "CPB",
  "370334104": "GIS",
  "487836108": "K",
  "423074103": "HSY",
  "832696405": "SJM",
  "579780206": "MKC",
  "127055101": "CBT",
  "171340102": "CHD",
  "189054109": "CLX",
  "74005P104": "PX",
  "549498103": "LYB",
  "150870103": "CE",
  "172062101": "CINF",
  "316773100_2": "FITB",
  "53220K504": "LGF-A",
  "012653101_2": "ALB",
  "039483102": "ADM",
  "12008R107": "BLDR",
  "12189T104": "BNI",
  "749685103": "RPM",
  "144285103": "CRS",
  "432833101": "HLT",
  "571903202": "MAR",
  "448579102": "H",
  "983134107": "WYNN",
  "552953101": "MGM",
  "12769G100": "CZR",
  "780153102": "RCL",
  "143658300": "CCL",
  "G66721104": "NCLH",
  "247361702": "DAL",
  "910047109": "UAL",
  "844741108": "LUV",
  "02376R102": "AAL",
  "30212P303": "EXPE",
  "896945201": "TRIP",
  "89677Q107": "TCOM",
  "04316A108": "ARW",
  "053807103": "AVT",
  "466313103": "JBL",
  "Y2573F102": "FLEX",
  "75524B104": "RBC",
  "89832Q109_2": "TFC",
  "177376100": "CTXS",
  "629579103": "NWL",
  "418056107": "HAS",
  "577081102": "MAT",
  "918204108": "VFC",
  "744320102": "PRU",
  "59156R108": "MET",
  "026874784": "AIG",
  "416515104": "HIG",
  "741503403": "BKNG",
  "29272W109": "ENPH",
  "336433107": "FSLR",
  "00164V103": "AMCX",
  "83417M104": "SEDG",
  "09075V102": "BNTX",
  "60770K107": "MRNA",
  "015351109": "ALXN",
  "74977R105": "RKT",
  "98954M200": "Z",
  "98954M101": "ZG",
  "194014502": "ESAB",
  "29414B104": "EPAM",
  "192446102": "CTSH",
  "36237H101": "GIII",
  "12541W209": "CHRW",
  "445658107": "JBHT",
  "499049104": "KNX",
  "786514208": "SAIA",
  "983793100": "XPO",
  "36262G101": "GXO",
  "67066G104_2": "NVDA",
  "751212101": "RL",
  "876030107": "TPR",
  "693656100": "PVH",
  "364760108": "GAP",
  "002896207": "ANF",
  "02553E106": "AEO",
  "917047102": "URBN",
  "115637209": "BF-B",
  "60855R100": "MOH",
  "412822108": "HOG",
  "731068102": "PII",
  "117043109": "BC",
  "929740108": "WAB",
  "688239201": "OSK",
  "693718108": "PCAR",
  "231021106": "CMI",
  "880779103": "TEX",
  "911363109": "URI",
  "443201108": "HWM",
  "053499109": "AVTR",
  "881624209": "TEVA",
  "46187W107": "INVH",
  "02665T306": "AMH",
  "59522J103": "MAA",
  "902653104": "UDR",
  "133131102": "CPT",
  "297178105": "ESS",
  "40414L109": "DOC",
  "92276F100": "VTR",
  "925652109": "VICI",
  "36467J108": "GLPI",
  "45784P101": "PODD",
  "012653101_3": "ALB",
  "45337C102": "INCY",
  "018802108": "LNT",
  "125896100": "CMS",
  "233331107": "DTE",
  "26884L109": "EQT",
  "25278X109": "FANG",
  "674215207": "CHRD",
  "71654V408": "PBR",
  "91912E105": "VALE",
  "05545E209": "BHP",
  "767204100": "RIO",
  "007974108": "AEM",
  "067901108": "GOLD",
  "962879102": "WPM",
  "351858105": "FNV",
  "780287108": "RGLD",
  "13321L108": "CCJ",
  "099502106": "BAH",
  "525327102": "LDOS",
  "12685J105": "CACI",
  "78467J100": "SSNC",
  "31620M106_2": "FIS",
  "37940X102": "GPN",
  "337738108_2": "FI",
  "46625H100_2": "JPM",
  "891027104": "TGLS",
  "115236101": "BRO",
  "316773100_3": "FITB",
  "70931T103": "PNNT",
  "070101109": "BBW",
  "092113109": "BKH",
  "05591B109": "BKTI",
  "095306106": "BLBD",
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?${tagName}>`,
    "i"
  );
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : "";
}

function parseInfoTableXml(xml: string, filedAt: string): Parsed13FHolding[] {
  const blocks =
    xml.match(
      /<(?:[a-zA-Z0-9_]+:)?infoTable(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_]+:)?infoTable>/gi
    ) ?? [];

  const byCusip = new Map<
    string,
    { cusip: string; issuerName: string; shares: number; valueRaw: number }
  >();

  for (const b of blocks) {
    // Skip put/call option lines to keep pure equity positions clean
    const putCall = extractTag(b, "putCall");
    if (putCall) continue;

    const cusip = extractTag(b, "cusip").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!cusip) continue;

    const issuerName = extractTag(b, "nameOfIssuer") || cusip;
    const valueNum = Number(extractTag(b, "value").replace(/,/g, ""));
    const shrsBlock = extractTag(b, "shrsOrPrnAmt") || b;
    const sharesNum = Number(extractTag(shrsBlock, "sshPrnamt").replace(/,/g, ""));
    const shrsType = extractTag(shrsBlock, "sshPrnamtType").toUpperCase();
    // Skip principal-amount bonds (PRN) unless shares
    if (shrsType === "PRN") continue;
    if (!Number.isFinite(sharesNum) || sharesNum <= 0) continue;
    if (!Number.isFinite(valueNum) || valueNum <= 0) continue;

    const existing = byCusip.get(cusip);
    if (existing) {
      existing.shares += sharesNum;
      existing.valueRaw += valueNum;
    } else {
      byCusip.set(cusip, {
        cusip,
        issuerName,
        shares: sharesNum,
        valueRaw: valueNum,
      });
    }
  }

  const rows = Array.from(byCusip.values());
  if (rows.length === 0) return [];

  // SEC switched 13F-HR XML <value> from $thousands to $exact dollars on 2023-01-03.
  // Double-check median implied share price so even legacy/quirky filings normalize cleanly.
  const impliedPrices = rows
    .map((r) => r.valueRaw / r.shares)
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);
  const medianPrice = impliedPrices[Math.floor(impliedPrices.length / 2)] ?? 50;
  const multiplier =
    filedAt < "2023-01-03" || medianPrice < 1.5 ? 1000 : 1;

  return rows
    .map((r) => ({
      cusip: r.cusip,
      issuerName: r.issuerName,
      shares: Math.round(r.shares),
      valueUsd: Math.round(r.valueRaw * multiplier),
    }))
    .sort((a, b) => b.valueUsd - a.valueUsd);
}

async function fetchSingle13FFiling(
  cik10: string,
  accession: string,
  filedAt: string,
  periodEnd: string
): Promise<Parsed13FFiling | null> {
  const ua = getSecUserAgent();
  const cikNum = String(Number(cik10));
  const accNoDash = accession.replace(/-/g, "");
  const indexUrl = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDash}/index.json`;

  const idxRes = await fetch(indexUrl, {
    headers: { "User-Agent": ua, Accept: "application/json" },
    cache: "no-store",
  });
  if (!idxRes.ok) return null;
  const idxJson = (await idxRes.json()) as {
    directory?: { item?: Array<{ name: string; size?: string }> };
  };
  const items = idxJson.directory?.item ?? [];

  // Candidate XML files: prefer names containing 'info' or 'table' or non-primary_doc .xml
  const xmlFiles = items
    .map((i) => i.name)
    .filter((n) => n.toLowerCase().endsWith(".xml"))
    .filter((n) => !n.toLowerCase().includes("primary_doc"))
    .sort((a, b) => {
      const score = (s: string) => {
        const l = s.toLowerCase();
        if (l.includes("infotable") || l.includes("informationtable")) return 0;
        if (l.includes("13f") || l.includes("table")) return 1;
        return 2;
      };
      return score(a) - score(b);
    });

  for (const fileName of xmlFiles.slice(0, 3)) {
    const xmlUrl = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDash}/${fileName}`;
    await sleep(120);
    const xmlRes = await fetch(xmlUrl, {
      headers: { "User-Agent": ua, Accept: "application/xml,text/xml,*/*" },
      cache: "no-store",
    });
    if (!xmlRes.ok) continue;
    const xmlText = await xmlRes.text();
    if (!/infoTable/i.test(xmlText)) continue;

    const holdings = parseInfoTableXml(xmlText, filedAt);
    if (holdings.length > 0) {
      const totalValueUsd = holdings.reduce((s, h) => s + h.valueUsd, 0);
      return {
        accessionNumber: accession,
        filedAt,
        periodEnd,
        holdings,
        totalValueUsd,
      };
    }
  }
  return null;
}

export async function fetchLatestTwo13FFilings(cikRaw: string): Promise<{
  latest: Parsed13FFiling | null;
  previous: Parsed13FFiling | null;
}> {
  const cik10 = cikRaw.replace(/\D/g, "").padStart(10, "0");
  const ua = getSecUserAgent();
  const subUrl = `https://data.sec.gov/submissions/CIK${cik10}.json`;

  const res = await fetch(subUrl, {
    headers: { "User-Agent": ua, Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`SEC submissions 조회 실패 (CIK ${cik10}, HTTP ${res.status})`);
  }
  const sub = (await res.json()) as {
    filings?: {
      recent?: {
        form?: string[];
        accessionNumber?: string[];
        filingDate?: string[];
        reportDate?: string[];
      };
    };
  };
  const recent = sub.filings?.recent;
  if (!recent?.form) return { latest: null, previous: null };

  // Check if latest 13F is a 13F-NT (Notice pointing to a parent reporting manager CIK)
  let activeCik10 = cik10;
  let activeRecent = recent;
  for (let i = 0; i < (activeRecent.form?.length ?? 0); i++) {
    const f = activeRecent.form![i];
    if (f === "13F-HR" || f === "13F-HR/A") break;
    if (f === "13F-NT") {
      try {
        const ntAcc = (activeRecent.accessionNumber?.[i] ?? "").replace(/-/g, "");
        const cikNum = String(Number(activeCik10));
        const ntRes = await fetch(
          `https://www.sec.gov/Archives/edgar/data/${cikNum}/${ntAcc}/primary_doc.xml`,
          { headers: { "User-Agent": ua }, cache: "no-store" }
        );
        if (ntRes.ok) {
          const ntXml = await ntRes.text();
          const parentCik = extractTag(ntXml, "otherManager")
            ? extractTag(extractTag(ntXml, "otherManager"), "cik")
            : "";
          if (parentCik && /^\d{4,10}$/.test(parentCik)) {
            const nextCik10 = parentCik.padStart(10, "0");
            if (nextCik10 !== activeCik10) {
              await sleep(140);
              const pRes = await fetch(
                `https://data.sec.gov/submissions/CIK${nextCik10}.json`,
                { headers: { "User-Agent": ua, Accept: "application/json" }, cache: "no-store" }
              );
              if (pRes.ok) {
                const pSub = (await pRes.json()) as {
                  filings?: {
                    recent?: {
                      form?: string[];
                      accessionNumber?: string[];
                      filingDate?: string[];
                      reportDate?: string[];
                    };
                  };
                };
                if (pSub.filings?.recent?.form) {
                  activeCik10 = nextCik10;
                  activeRecent = pSub.filings.recent;
                }
              }
            }
          }
        }
      } catch {
        // fallback to original CIK's latest 13F-HR
      }
      break;
    }
  }

  // Pick distinct reporting periods for 13F-HR or 13F-HR/A (preferring latest filing per quarter)
  const seenPeriods = new Set<string>();
  const targets: Array<{ accession: string; filedAt: string; periodEnd: string }> = [];
  for (let i = 0; i < (activeRecent.form?.length ?? 0); i++) {
    const form = activeRecent.form![i];
    if (form !== "13F-HR" && form !== "13F-HR/A") continue;
    const periodEnd = activeRecent.reportDate?.[i] || activeRecent.filingDate?.[i] || "";
    if (!periodEnd || seenPeriods.has(periodEnd)) continue;
    seenPeriods.add(periodEnd);
    targets.push({
      accession: activeRecent.accessionNumber?.[i] ?? "",
      filedAt: activeRecent.filingDate?.[i] ?? "",
      periodEnd,
    });
    if (targets.length >= 2) break;
  }

  if (targets.length === 0) return { latest: null, previous: null };

  const latest = await fetchSingle13FFiling(
    activeCik10,
    targets[0].accession,
    targets[0].filedAt,
    targets[0].periodEnd
  );
  let previous: Parsed13FFiling | null = null;
  if (targets.length >= 2) {
    await sleep(150);
    previous = await fetchSingle13FFiling(
      activeCik10,
      targets[1].accession,
      targets[1].filedAt,
      targets[1].periodEnd
    );
  }
  return { latest, previous };
}

function normalizeCompanyKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/\b(INC|CORP|CORPORATION|CO|LTD|PLC|HOLDINGS|HLDGS|GROUP|CLASS|CL|NEW|COM|SHS|ADR|SPONSORED|THE|DEL|NV|SA|SE|AG)\b/g, "")
    .replace(/[^A-Z0-9]/g, "")
    .trim();
}

export async function resolveCusipsToTickers(
  holdings: Array<{ cusip: string; issuerName: string }>,
  universeMap: Map<string, string> // normalizedName -> ticker
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const unresolved: Array<{ cusip: string; issuerName: string }> = [];

  for (const h of holdings) {
    const direct = KNOWN_CUSIP_TO_TICKER[h.cusip];
    if (direct) {
      result.set(h.cusip, direct);
      continue;
    }
    const norm = normalizeCompanyKey(h.issuerName);
    if (norm.length >= 3 && universeMap.has(norm)) {
      result.set(h.cusip, universeMap.get(norm)!);
      continue;
    }
    unresolved.push(h);
  }

  // Use OpenFIGI public endpoint (free, up to 10 items per unauthenticated request) for top unresolved CUSIPs
  const topUnresolved = unresolved.slice(0, 20);
  for (let i = 0; i < topUnresolved.length; i += 10) {
    const batch = topUnresolved.slice(i, i + 10);
    try {
      const figiRes = await fetch("https://api.openfigi.com/v3/mapping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          batch.map((b) => ({ idType: "ID_CUSIP", idValue: b.cusip, exchCode: "US" }))
        ),
        cache: "no-store",
      });
      if (figiRes.ok) {
        const arr = (await figiRes.json()) as Array<{
          data?: Array<{ ticker?: string; marketSector?: string }>;
        }>;
        arr.forEach((entry, idx) => {
          const hit =
            entry.data?.find((d) => d.marketSector === "Equity" && d.ticker) ??
            entry.data?.[0];
          if (hit?.ticker) {
            result.set(batch[idx].cusip, hit.ticker.replace(/\s+/g, "-").toUpperCase());
          }
        });
      }
    } catch {
      // ignore OpenFIGI rate limits
    }
    if (i + 10 < topUnresolved.length) await sleep(350);
  }

  return result;
}

export function buildNameToTickerMap(
  universeRows: Array<{ ticker: string; name: string }>
): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of universeRows) {
    const k = normalizeCompanyKey(r.name || "");
    if (k.length >= 3 && !m.has(k)) {
      m.set(k, r.ticker.toUpperCase());
    }
  }
  return m;
}
