// 硬指标提取与评分引擎
// 目标：从导师主页文本中抽取「可量化、可核验」的科研硬指标，并按保研适配度打分。

// ---------- 基金项目层级 ----------

/**
 * 基金项目分级（按含金量）。
 * level 越高越强，weight 用于加权得分。
 */
export const FUND_LEVELS = [
  {
    level: 10,
    weight: 40,
    name: '国家重点研发计划',
    patterns: [/国家(重点)?研发计划/, /重点研发计划/, /科技部.*重点专项/],
  },
  {
    level: 9,
    weight: 40,
    name: '国家自然科学基金重大项目',
    patterns: [/国家自然科学基金.*重大项目/, /国家自然科学基金.*重大研究计划/],
  },
  {
    level: 8,
    weight: 30,
    name: '国家自然科学基金重点项目',
    patterns: [/国家自然科学基金[^。；;]{0,14}?重点项目/, /国家自然科学基金[^。；;]{0,14}?重点支持/],
  },
  {
    level: 7,
    weight: 25,
    name: '国家自然科学基金面上项目',
    patterns: [/国家自然科学基金[^。；;]{0,14}?面上/],
  },
  {
    level: 6,
    weight: 20,
    name: '国家自然科学基金青年/优青',
    patterns: [/国家自然科学基金.*青年/, /青年科学基金/, /优青/],
  },
  {
    level: 5,
    weight: 18,
    name: '国家自然科学基金联合/区域/重点支持',
    patterns: [/国家自然科学基金.*(联合|区域|重点支持)/],
  },
  {
    level: 4,
    weight: 12,
    name: '国家级其它（基金委/社科/863/973）',
    patterns: [/国家社会科学基金/, /国家基金委/, /863计划/, /973计划/, /国家杰出青年/],
  },
  {
    level: 3,
    weight: 9,
    name: '省部级重点项目',
    patterns: [/省.*(重点|重大|前沿|择优).*项目/, /教育部.*(项目|青年)/, /江苏省.*(重点|重大项目)/],
  },
  {
    level: 2,
    weight: 5,
    name: '省部级一般项目',
    patterns: [/省级/, /省自然科学基金/, /教育部/, /省科技/, /省教育厅/, /省高校自然科学基金/],
  },
  {
    level: 1,
    weight: 3,
    name: '厅局级/校级/横向项目',
    patterns: [/校(级|人才|启动)/, /省(属)?厅/, /横向/, /企业委托/],
  },
];

/** 识别项目所属层级；返回最高层级 */
export function classifyFund(text = '') {
  const t = text.replace(/\s+/g, '');
  for (const f of FUND_LEVELS) {
    if (f.patterns.some((p) => p.test(t))) return f;
  }
  return null;
}

/** 识别主持角色 */
export function classifyRole(text = '') {
  const t = text.replace(/\s+/g, '');
  if (/主持人|主持|首席|第一承担人|项目负责人/.test(t)) return '主持';
  if (/课题负责人|课题主持/.test(t)) return '课题主持';
  if (/参与|子课题|合作研究|主要成员/.test(t)) return '参与';
  return '';
}

/** 识别项目状态 */
export function classifyStatus(text = '') {
  const t = text.replace(/\s+/g, '');
  if (/在研|进行中/.test(t)) return '在研';
  if (/结题|已结题/.test(t)) return '结题';
  if (/立项|获批/.test(t)) return '立项';
  return '';
}

// ---------- 期刊 / 论文层级 ----------

/**
 * 期刊层级识别。返回 { tier, label, weight }
 * tier: 5=顶刊/Nature级, 4=SCI一区/顶会, 3=SCI二区, 2=SCI三区/中文权威, 1=普通
 */
export const PAPER_TIERS = [
  {
    tier: 5,
    weight: 25,
    label: '顶刊/顶会',
    patterns: [
      /Nature\s*(Communications|Sustainability|Climate\s*Change|Geoscience|Ecology|Materials|Chemistry|Energy|Nanotechnology|Photonics|Food|Plants|Biotechnology|Methods|Reviews)/i, /Science\s*Advances/i,
      /Nature\s*(Climate\s*Change|Machine\s*Intelligence|Sustainability)/i,
      /Science\s*(Advances|Reports)/i, /PNAS/, /Lancet/, /Nature\s*Reviews/,
      /\bIEEE\s*TPAMI\b/i, /\bIEEE\s*TIP\b/i, /Transactions\s*on\s*Pattern\s*Analysis/i,
      /\bCVPR\b/i, /\bICCV\b/i, /\bECCV\b/i, /\bNeurIPS\b/i, /\bICLR\b/i, /\bAAAI\b/i,
      /\bACL\b/i, /\bEMNLP\b/i, /\bKDD\b/i, /SIGGRAPH/i,
    ],
  },
  {
    tier: 4,
    weight: 15,
    label: 'SCI一区/CCF-A',
    patterns: [
      /IEEE\s*Trans/i, /Transactions\s*on\s*(Image|Neural|Pattern|Cybernetics|Intelligent|Neural Networks)/i,
      /ACM\s*Trans/i, /Springer\s*(Journal|Lecture)/i,
      /\bJCR\b/i, /中科院[一区1区]/, /一区\s*(Top)?\s*期刊/,
      /The\s+Innovation/i, /Remote\s+Sensing\s+of\s+Environment/i, /\bESD\b/i,
      /\bGRL\b/i, /Geophysical\s+Research\s+Letters/i, /\bBAMS\b/i,
    ],
  },
  {
    tier: 3,
    weight: 10,
    label: 'SCI二区/CCF-B',
    patterns: [
      /\bSCI\b/i, /\bEI\b/i, /二区/, /CCF-?B/i,
      /Remote\s+Sensing/i, /\bRSE\b/i, /\bHESS\b/i, /Catena/i, /\bGPC\b/i,
      /Environmental\s+Modelling\s*&\s*Software/i, /\bEM\b/i, /\bAMT\b/i, /\bACP\b/i,
    ],
  },
  {
    tier: 2,
    weight: 5,
    label: '中文核心/SCI三区',
    patterns: [/中文核心/, /核心期刊/, /CSCD/, /北大核心/, /\bEI\b/],
  },
  {
    tier: 1,
    weight: 2,
    label: '一般期刊/会议',
    patterns: [/期刊/, /会议/, /学报/],
  },
];

/**
 * 已知期刊 -> 层级映射表。
 * 依据各刊在遥感/气象/计算机领域通行的分区与影响力给出层级。
 */
export const JOURNAL_TIERS = [
  // 顶刊 / 顶会级
  { tier: 5, name: 'Nature Communications', patterns: [/^Nature Communications$/i] },
  { tier: 5, name: 'Nature Sustainability', patterns: [/^Nature Sustainability$/i] },
  { tier: 5, name: 'The Innovation', patterns: [/^The Innovation$/i] },
  { tier: 5, name: 'IEEE TPAMI / TIP', patterns: [/IEEE Transactions on (Pattern Analysis|Image Processing)/i] },
  { tier: 5, name: 'IEEE TIFS / TNNLS', patterns: [/IEEE Transactions on (Information Forensics|Neural Networks)/i] },
  { tier: 5, name: 'Remote Sensing of Environment', patterns: [/^Remote Sensing of Environment$/i] },
  { tier: 5, name: 'ISPRS JPRS', patterns: [/ISPRS Journal of Photogrammetry/i] },
  { tier: 5, name: 'Nature/Science 主刊', patterns: [/^Nature$/i, /^Science$/i] },

  // 一区 / CCF-A
  { tier: 4, name: 'IEEE TGRS', patterns: [/IEEE Transactions on Geoscience and Remote Sensing/i] },
  { tier: 4, name: 'IEEE JSTARS', patterns: [/IEEE Journal of Selected Topics in Applied Earth/i] },
  { tier: 4, name: 'IEEE Trans 系列', patterns: [/IEEE Transactions on /i] },
  { tier: 4, name: 'ACM Trans 系列', patterns: [/ACM Transactions on /i] },
  { tier: 4, name: 'Springer 期刊', patterns: [/^Springer/i, /Lecture Notes in Computer Science/i] },
  { tier: 4, name: 'Elsevier 高影响期刊', patterns: [/Environmental Modelling & Software/i, /Journal of Hydrology$/i] },
  { tier: 4, name: 'Geophysical Research Letters', patterns: [/Geophysical Research Letters/i] },
  { tier: 4, name: 'JAMES/BAMS', patterns: [/Journal of the Atmospheric Sciences/i, /Bulletin of the American Meteorological Society/i] },

  // 二区 / CCF-B
  { tier: 3, name: 'Remote Sensing (MDPI)', patterns: [/^Remote Sensing$/i] },
  { tier: 3, name: 'Remote Sensing Letters', patterns: [/^Remote Sensing Letters$/i] },
  { tier: 3, name: 'JARS', patterns: [/Journal of Applied Remote Sensing/i] },
  { tier: 3, name: 'Engineering Applications of AI', patterns: [/Engineering Applications of Artificial Intelligence/i] },
  { tier: 3, name: 'Computers & Industrial Engineering', patterns: [/Computers & Industrial Engineering/i] },
  { tier: 3, name: 'Expert Systems with Applications', patterns: [/Expert Systems with Applications/i] },
  { tier: 3, name: 'Information Fusion', patterns: [/Information Fusion/i] },
  { tier: 3, name: 'Knowledge-Based Systems', patterns: [/Knowledge-Based Systems/i] },
  { tier: 3, name: 'Applied Soft Computing', patterns: [/Applied Soft Computing/i] },
  { tier: 3, name: 'Neural Networks', patterns: [/^Neural Networks$/i] },
  { tier: 3, name: 'Pattern Recognition', patterns: [/^Pattern Recognition$/i] },
  { tier: 3, name: 'Future Generation Computer Systems', patterns: [/Future Generation Computer Systems/i] },
  { tier: 3, name: 'Information Sciences', patterns: [/Information Sciences/i] },
  { tier: 3, name: 'Applied Intelligence', patterns: [/Applied Intelligence/i] },
  { tier: 3, name: 'Computers & Security', patterns: [/Computers & Security/i] },
  { tier: 3, name: 'Journal of Network and Computer Applications', patterns: [/Journal of Network and Computer Applications/i] },
  { tier: 3, name: '气候/水文二区', patterns: [/Advances in Climate Change Research/i, /Global and Planetary Change/i, /Atmospheric Research/i, /Atmospheric Chemistry and Physics/i, /^Catena$/i, /Environmental Research Letters/i, /Environmental Impact Assessment Review/i, /Ecological Indicators/i, /Agricultural Water Management/i, /Journal of Hydrology: Regional Studies/i, /Climate Dynamics/i] },
  { tier: 3, name: 'Science 子刊', patterns: [/^Scientific Reports$/i, /Scientific Data/i] },

  // 中文核心 / 三区
  { tier: 2, name: '中文核心期刊', patterns: [/电子与信息学报/, /计算机学报/, /计算机研究与发展/, /软件学报/, /自动化学报/, /中国科学/, /^计算机应用$/, /^计算机科学$/, /通信学报/, /电子学报/] },
  { tier: 2, name: 'SCI 三区及以下', patterns: [/Sensors$/i, /^Optics Express$/i, /Journal of Alloys and Compounds/i, /Materials Today/i] },

  // ---- 南京林业大学相关领域（林业/木材/材料/化工/生态/环境）补充 ----
  { tier: 5, name: 'Nature/Science/Cell 子刊大刊', patterns: [/Nature\s*(Communications|Sustainability|Climate\s*Change|Geoscience|Ecology|Materials|Chemistry|Energy|Nanotechnology|Photonics|Food|Plants|Biotechnology|Methods|Reviews|Machine\s*Intelligence|Cities\s*&\s*Environment|Water)/i, /Science\s*Advances/i, /\bPNAS\b/] },
  { tier: 5, name: '材料/化学顶刊', patterns: [/Advanced\s*Materials/i, /Advanced\s*Functional\s*Materials/i, /Angewandte\s*Chemie/i, /ACS\s*Nano/i, /Advanced\s*Energy\s*Materials/i, /Angew\s*Chem/i] },
  { tier: 4, name: '一区（农林/生态/材料/环境）', patterns: [/Bioresource\s*Technology/i, /Chemical\s*Engineering\s*Journal/i, /Journal\s*of\s*Cleaner\s*Production/i, /Industrial\s*Crops\s*(and|&)\s*Products/i, /Carbohydrate\s*Polymers/i, /Forest\s*Ecology\s*(and|&)\s*Management/i, /Tree\s*Physiology/i, /Global\s*Change\s*Biology/i, /New\s*Phytologist/i, /Plant\s*Physiology/i, /Water\s*Research/i, /Environmental\s*Science\s*(&|and)\s*Technology/i, /ACS\s*Catalysis/i, /ACS\s*Sustainable\s*Chem/i, /Green\s*Chemistry/i, /Journal\s*of\s*Materials\s*Chemistry/i, /Chemistry\s*of\s*Materials/i, /Journal\s*of\s*Hazardous\s*Materials/i, /Environmental\s*Pollution/i, /Journal\s*of\s*Ecology/i, /Journal\s*of\s*Applied\s*Ecology/i, /Molecular\s*Ecology/i, /Soil\s*Biology\s*(and|&)\s*Biochemistry/i, /Renewable\s*(and|&)\s*Sustainable\s*Energy/i, /Applied\s*Energy/i, /Energy\s*Conversion\s*(and|&)\s*Management/i, /Bioresource\s*Technol/i] },
  { tier: 3, name: '二区（农林/生态/材料/环境）', patterns: [/Forest\s*Policy\s*(and|&)\s*Economics/i, /Agricultural\s*(and|&)\s*Forest\s*Meteorology/i, /Science\s*of\s*the\s*Total\s*Environment/i, /Biological\s*Conservation/i, /Ecological\s*Indicators/i, /Journal\s*of\s*Hydrology/i, /Tree\s*Genetics\s*(and|&)\s*Genomes/i, /BMC\s*Biology/i, /Plant\s*Cell/i, /Journal\s*of\s*Experimental\s*Botany/i, /Cellulose/i, /Wood\s*Science\s*(and|&)\s*Technology/i, /Holzforschung/i, /Journal\s*of\s*BioResources/i, /BioResources/i, /Fuel/i, /Combustion\s*(and|&)\s*Flame/i, /Energy/i, /Biomass\s*(and|&)\s*Bioenergy/i, /Journal\s*of\s*Forestry\s*Research/i, /European\s*Journal\s*of\s*Forest\s*Research/i, /Forest\s*Ecosystems/i, /Land\s*Degradation\s*(and|&)\s*Development/i, /Ecological\s*Engineering/i, /Journal\s*of\s*Environmental\s*Management/i, /Science\s*China/i, /Journal\s*of\s*Phycology/i, /Plant\s*and\s*Soil/i, /Plant\s*Cell\s*(and|&)\s*Environment/i, /Journal\s*of\s*Integrative\s*Plant\s*Biology/i, /Horticulture\s*Research/i] },
  { tier: 2, name: '中文核心（农林/林业/材料）', patterns: [/林业科学/, /南京林业大学学报/, /生态学报/, /植物生态学报/, /应用生态学报/, /林业工程学报/, /木材科学与技术/, /中国造纸/, /中国造纸学报/, /化工学报/, /化工进展/, /环境科学/, /农业工程学报/, /农业机械学报/, /计算机学报/, /软件学报/, /电子学报/, /管理世界/, /中国管理科学/, /机械工程学报/, /交通运输工程学报/, /土木工程学报/, /中国公路学报/, /建筑结构学报/, /统计学/, /经济研究/, /中国软科学/] },
];

/**
 * 识别单篇论文的期刊层级。
 * 优先用已知刊名表精确判定；未命中时回退到正则特征匹配。
 */
export function classifyPaper(text = '', journal = '') {
  const j = (journal || '').trim();
  if (j) {
    for (const t of JOURNAL_TIERS) {
      if (t.patterns.some((re) => re.test(j))) {
        return { tier: t.tier, weight: t.tier * 5, label: t.name };
      }
    }
  }
  for (const p of PAPER_TIERS) {
    if (p.patterns.some((re) => re.test(text))) return p;
  }
  return null;
}

/**
 * 从简介正文抽取「自述型硬指标」。
 * 许多教师在个人简介里直接写明：
 *   - "主持国家自然科学基金青年基金等项目4项"
 *   - "发表论文23篇，其中17篇发表于中科院一区期刊、CCF-A"
 *   - "2027预计招收保研、考研硕士5名"
 *   - "Google Scholar引用950余次，H指数16"
 * 这类表述比列表页更完整，作为补充信号。
 */
export function parseSelfReportedStats(text = '') {
  const t = text.replace(/\s+/g, '');
  const out = {};

  // 论文总数：兼容「发表 SCI 论文总计 20 余篇」「发表论文20篇」「论文数30篇」等写法
  const pm =
    t.match(/发表[^。；;]{0,12}?论文(?:总计|共计|累计|共)?\s*(\d+)\s*余?篇/) ||
    t.match(/发表(?:相关)?(?:研究)?论文(\d+)\s*篇/) ||
    t.match(/论文(?:数)?(\d+)\s*篇/);
  if (pm) out.paperCount = Number(pm[1]);

  // 一区/顶刊/CCF-A 数量
  const t1 = t.match(/(\d+)\s*篇(?:发表于)?[^。]{0,20}(?:中科院)?一区/) ||
             t.match(/(\d+)\s*篇[^。]{0,20}CCF-?A/i) ||
             t.match(/(\d+)\s*篇[^。]{0,20}顶(?:刊|会|尖)/);
  if (t1) out.topPapers = Number(t1[1]);

  // A 类论文数
  const aM = t.match(/(\d+)\s*篇[^。]{0,15}A\s*类论文/i);
  if (aM) out.aPapers = Number(aM[1]);

  // 基金项目数：必须紧邻"项目...项"，且前面有主持/承担等动词限定，
  // 否则容易把"已完成项目16项"之类的其它表述误判为基金项目数量
  const fm = t.match(
    /(?:主持|承担|获批|获得|牵头)[^。]{0,40}?(?:项目|课题|基金)\s*(\d+)\s*项/
  );
  if (fm) out.fundCount = Number(fm[1]);

  // 汇总表述："先后主持和参与国家、省部级科研项目16项"
  // 此时只知道数量与层级描述，无法拆分具体项目
  const agg = t.match(
    /(?:先后|累计)?(?:主持和参与|主持与参与|主持、参与|承担)[^。]{0,25}?(国家|国家级)?[、，]?\s*(省部级|省级|部级|校级)?[^。]{0,10}?(?:科研)?项目\s*(\d+)\s*项/
  );
  if (agg) {
    out.aggFundCount = Number(agg[3]);
    if (/国家/.test(agg[1] || '')) out.aggFundLevel = 7;      // 含国家级
    else if (/省部级|部级/.test(agg[2] || '')) out.aggFundLevel = 2;
    else if (/省级/.test(agg[2] || '')) out.aggFundLevel = 2;
    else out.aggFundLevel = 1;
    // 汇总数量若大于明细数量，以汇总为准
    if (out.aggFundCount > (out.fundCount || 0)) out.fundCount = out.aggFundCount;
  }

  // 招生名额
  const em = t.match(/(?:预计|拟|计划)?(?:招收|招生)[^。]{0,40}?(\d+)\s*名/) ||
             t.match(/(?:预计|拟|计划)[^。]{0,20}?(\d+)\s*名/);
  if (em) out.quotaNum = Number(em[1]);

  // 明确招生信号：必须出现实质表述，仅出现栏目名「招生信息」不算。
  // 覆盖三类：①招收/招生+数量 ②名额+数字 ③欢迎/诚聘+学生+加入/联系/报考。
  // 关键：③必须排除「欢迎访问主页」「欢迎投稿」等非招生语境，用排除字符类拦截。
  // 不用单字排除（「相关领域」的「关」会被误伤），改用完整干扰词组
  const NOISE_WORDS = '(?:访问|投稿|查阅|浏览|了解详情|参见|下载|注册|关注我们|订阅)';
  const student = '(?:本科生|研究生|硕士生|博士生|保研|考研)';
  // 距离放宽到 60 字，覆盖「欢迎对A、B、C…等方向感兴趣的研究生、本科生加入本团队」这类长表述；
  // 要求欢迎语后面不直接跟干扰词组（访问/投稿等），避免「欢迎访问主页」「欢迎投稿」误判。
  const welcomeRe = new RegExp(
    `(?:欢迎|热忱欢迎|诚聘|招募)(?!${NOISE_WORDS})[^。；;]{0,60}?${student}[^。；;]{0,25}?(?:加入|与我联系|联系我们|报考|申请|加盟|发送简历)`
  );
  out.hasQuota = /(?:招收|招生|拟招收|计划招收)[^。；;]{0,40}?(?:\d+\s*名|若干|数名)/.test(text)
    || /(?:名额|招收人数)[^。；;]{0,20}?\d+/.test(text)
    || welcomeRe.test(text)
    || /(?:预计|拟|计划)[^。；;]{0,30}?招收/.test(text);

  // 自述导师信号：官网结构化字段为空，但主页正文明确表达招研究生/带团队。
  // 用于把「李龙燕」这类老师标记为「自述带生」，与官方硕导/博导区分开。
  out.selfTutorSignal =
    welcomeRe.test(text)
    || /(?:指导|招收|培养)[^。；;]{0,12}?(?:硕士生|研究生|博士生)/.test(text)
    || /担任(?:硕导|博导|研究生导师)/.test(text);

  // 引用数与 H 指数
  const cm = t.match(/引用\s*(\d+)\s*余?次/);
  if (cm) out.citations = Number(cm[1]);
  const hm = t.match(/H\s*指数\s*(\d+)/i);
  if (hm) out.hIndex = Number(hm[1]);

  // 团队规模
  const sm = t.match(/(?:已|累计)?毕业(?:硕士生|研究生)\s*(\d+)\s*[名人]/);
  if (sm) out.graduated = Number(sm[1]);
  const cm2 = t.match(/在校硕士生\s*(\d+)\s*[名人]/);
  if (cm2) out.currentStudents = Number(cm2[1]);

  // 是否在研项目
  if (/在研项目\s*(\d+)\s*项/.test(t)) out.activeProjects = Number(t.match(/在研项目\s*(\d+)\s*项/)[1]);

  // 自述中明确点名的基金类型（用于补齐层级）
  const named = new Set();
  // 兼容「青年科学基金」「青年基金」「国家优青」「优秀青年基金」等多种写法。
  // 必须排除「江苏省自然科学基金青年基金」等省级同名项目，否则会把省级误抬成国家级。
  const youthRe = /国家自然科学基金[^。；;]{0,20}?(?:青年科学基金|青年基金|优秀青年基金|优青)/g;
  const normT = t.replace(/[，,]/g, '。'); // 逗号也作为断句，避免跨省/国表述
  if (youthRe.test(normT)) named.add('nsfc_youth');
  if (/国家自然科学基金[^，。]{0,12}?(面上项目|面上基金)/.test(t)) named.add('nsfc_general');
  if (/国家自然科学基金[^，。]{0,12}?(重点项目|重点项目)/.test(t)) named.add('nsfc_key');
  if (/国家自然科学基金[^，。]{0,12}?(重大项目)/.test(t)) named.add('nsfc_major');
  if (/国家重点研发计划|重点研发计划/.test(t)) named.add('national_key_rd');
  if (/国家自然科学基金/.test(t)) named.add('nsfc');
  if (named.size) out.namedFunds = [...named];

  return out;
}

/**
 * 由自述中点名的基金类型推断项目层级（取最高）。
 */
export function fundLevelFromNamed(named = []) {
  const map = {
    national_key_rd: 10,
    nsfc_major: 9,
    nsfc_key: 8,
    nsfc_general: 7,
    nsfc_youth: 6,
    nsfc: 5,
  };
  let best = 0;
  for (const n of named) if (map[n] && map[n] > best) best = map[n];
  return best;
}

/**
 * 依据自述硬指标校正论文层级：
 * 明确写出"中科院一区""CCF-A""顶刊"的论文按高层级计。
 */
export function tierFromSelfReport(stats = {}) {
  if (stats.topPapers > 0 || stats.aPapers > 0) return 5;
  if (stats.paperCount >= 10) return 3;
  if (stats.paperCount > 0) return 2;
  return 0;
}

// ---------- 招生信息解析 ----------

/**
 * 从招生信息文本中提取招生名额、专业代码、联系方式。
 */
export function parseEnrollment(text = '') {
  const t = text.replace(/\s+/g, '');
  const countMatch = t.match(/(\d+)\s*名/) || t.match(/招生(?:硕士研究生)?(?:若干|约)?(\d*)/);
  const majors = [...new Set(text.match(/\b(\d{6})\b/g) || [])];
  const majorNames = [
    ...new Set(
      (text.match(/[一-龥]{2,12}(?:\([A-Za-z]+\))?学硕|专硕/g) || [])
    ),
  ];
  const openMatch = text.match(/(招收|招生|拟招收)[^。；;]{0,80}/);
  const email = (text.match(/[\w.+-]+@[\w.-]+\.\w{2,}/) || [''])[0];
  const phone = (text.match(/(\d{3,4}-?\d{7,8}|1[3-9]\d{9})/) || [''])[1] || '';
  return {
    // 明确写"招收/招生"视为当年有招生名额
    hasQuota: /招收|招生|拟招/.test(text),
    quotaText: countMatch ? countMatch[0] : '',
    quotaNum: countMatch && countMatch[1] ? Number(countMatch[1]) : 0,
    majors,
    majorNames,
    summary: openMatch ? openMatch[0].trim() : '',
    email,
    phone,
  };
}

// ---------- 团队规模 ----------

/** 从简介/学生信息页提取指导学生规模 */
export function parseStudentScale(text = '') {
  const t = text.replace(/\s+/g, '');
  const master = t.match(/(?:指导|累计指导|已指导)?(?:硕士生|硕士研究生)\s*(\d+)\s*[名人]/);
  const bachelor = t.match(/(?:指导|累计指导|已指导)?(?:本科生|学生)\s*(\d+)\s*[名人]/);
  const phd = t.match(/(?:指导|累计指导|已指导)?(?:博士生)\s*(\d+)\s*[名人]/);
  const graduated = t.match(/(?:已)?毕业(?:硕士生|研究生)\s*(\d+)\s*[名人]/);
  const team = t.match(/团队(?:成员|现有|在校)?\s*(\d+)\s*[名人]/);
  return {
    master: master ? Number(master[1]) : 0,
    bachelor: bachelor ? Number(bachelor[1]) : 0,
    phd: phd ? Number(phd[1]) : 0,
    graduated: graduated ? Number(graduated[1]) : 0,
    team: team ? Number(team[1]) : 0,
  };
}

// ---------- 人才称号 ----------

export const HONORS = [
  { key: 'jinjiang', label: '国家杰青', weight: 30, patterns: [/国家杰出青年科学基金/, /杰青/] },
  { key: 'youqing', label: '国家优青', weight: 20, patterns: [/国家优秀青年科学基金/, /优青/] },
  { key: 'changjiang', label: '长江学者', weight: 30, patterns: [/长江学者/] },
  { key: 'wanpeng', label: '万人计划', weight: 20, patterns: [/万人计划/] },
  { key: 'beishida', label: '北师大博导引进', weight: 8, patterns: [/北京师范大学.*博导/, /北师大.*引进/] },
  { key: 'shuangchuang', label: '省双创/青年人才', weight: 10, patterns: [/双创人才/, /双创博士/, /省优青/] },
  { key: 'jiangsuyoung', label: '江苏省青年科学家', weight: 8, patterns: [/江苏省.*青年科学家/] },
  { key: 'youngteacher', label: '校级青年拔尖', weight: 4, patterns: [/青年拔尖/, /青年教师/] },
];

/**
 * 识别人才称号。
 * 需排除「优青」被「国家优秀青年科学基金」与「省优青」同时命中的情况，
 * 取最高层级；同时要求称号出现在合理语境中（避免栏目名误命中）。
 */
export function detectHonors(text = '') {
  const t = text.replace(/\s+/g, '');
  const found = [];
  for (const h of HONORS) {
    if (!h.patterns.some((p) => p.test(t))) continue;
    // 顶级称号必须自述为「获得/入选/获评」，排除「参与XX杰青项目」这类参与表述
    if (h.key === 'jinjiang' || h.key === 'youqing' || h.key === 'changjiang' || h.key === 'wanpeng') {
      const selfClaim = new RegExp(
        `(获得|获评|入选|入选为|当选|获国家|获评国家|荣获)[^。；;]{0,25}${h.patterns[0].source.replace(/\//g, '\\/')}`
      );
      const projectContext = /(参与|承担|负责)[^。；;]{0,30}?(杰青|优青|长江学者|万人计划)/.test(t);
      if (projectContext && !selfClaim.test(t)) continue;
    }
    found.push(h);
  }
  // 「国家杰青」与「优青」同时命中时，优青是被包含的低级称号，去重
  const hasJieqing = found.some((h) => h.key === 'jinjiang');
  if (hasJieqing) {
    return found.filter((h) => h.key !== 'youqing');
  }
  // 省级优青与国家级优青互斥：只有明确写「国家优秀青年」才算国家级
  if (found.some((h) => h.key === 'youqing')) {
    const national = /国家优秀青年科学基金|国家自然科学基金.{0,6}优青/.test(t);
    if (!national) {
      return found.filter((h) => h.key !== 'youqing');
    }
  }
  return found;
}

// ---------- 综合评分 ----------

/**
 * 计算硬指标总分（满分 100）。
 * 维度权重：
 *   项目层级 35 / 论文质量 25 / 招生信号 20 / 导师身份 12 / 团队规模 8
 */
export function computeScore(metrics) {
  const {
    fundLevel = 0,          // 项目最高层级 level
    fundCount = 0,          // 国家级项目数
    fundTotal = 0,          // 项目总数
    fundHosted = 0,         // 主持项目数
    paperTier = 0,          // 最高论文层级
    paperT4 = 0,            // 高层级论文数（tier>=3）
    paperCount = 0,
    hasQuota = false,
    quotaNum = 0,
    isDoctor = false,
    isMaster = false,
    rankLevel = 0,          // 职称分
    honorWeight = 0,
    students = 0,
    clicks = 0,
  } = metrics;

  let score = 0;
  const parts = {};

  // 1. 科研项目 35
  const fundScore =
    fundLevel * 2.2 +                     // 最高层级
    Math.min(fundCount, 5) * 1.6 +        // 国家级项目数量
    Math.min(fundHosted, 4) * 0.8 +       // 主持加成
    Math.min(fundTotal, 12) * 0.25;       // 项目总量
  parts.fund = Math.min(35, fundScore);
  score += parts.fund;

  // 2. 论文质量 25
  const paperScore =
    paperTier * 3.4 +
    Math.min(paperT4, 8) * 1.1 +
    Math.min(paperCount, 30) * 0.18;
  parts.paper = Math.min(25, paperScore);
  score += parts.paper;

  // 3. 招生信号 20
  let enroll = 0;
  if (hasQuota) enroll += 12;
  if (quotaNum > 0) enroll += Math.min(5, quotaNum * 0.8);
  if (hasQuota && quotaNum === 0) enroll += 3;   // "若干名"也算明确信号
  parts.enroll = Math.min(20, enroll);
  score += parts.enroll;

  // 4. 导师身份 12
  let identity = 0;
  if (isDoctor) identity += 7;
  else if (isMaster) identity += 4.5;
  identity += rankLevel;
  parts.identity = Math.min(12, identity);
  score += parts.identity;

  // 5. 团队与影响力 8
  const teamScore =
    Math.min(students, 15) * 0.35 +
    Math.min(honorWeight, 25) * 0.12 +
    Math.min(Math.log10(clicks + 1) * 1.6, 3);
  parts.team = Math.min(8, teamScore);
  score += parts.team;

  return { total: Math.round(score * 10) / 10, parts };
}

/** 职称分档（南京林业大学职称写法：教授/副教授/讲师/研究员/副研究员/实验师...） */
export function rankLevel(rank = '') {
  if (/副教授/.test(rank)) return 3;
  if (/教授/.test(rank)) return /特聘|讲席/.test(rank) ? 4.5 : 4;
  if (/副研究员/.test(rank)) return 3;
  if (/研究员/.test(rank)) return 4;
  if (/讲师/.test(rank)) return 1.8;
  if (/高级实验师|高级工程师/.test(rank)) return 1.2;
  if (/实验师|工程师|助理研究员/.test(rank)) return 0.8;
  if (/博士后|科研助理/.test(rank)) return 0.8;
  return 0;
}

/** 职称粗分类，用于筛选（顺序：先判副教授，避免被"教授"正则抢先命中） */
export function rankGroup(rank = '') {
  if (/副教授/.test(rank)) return '副教授';
  if (/教授/.test(rank)) return '教授';
  if (/副研究员/.test(rank)) return '副研究员';
  if (/研究员/.test(rank)) return '研究员';
  if (/讲师/.test(rank)) return '讲师';
  if (/实验师|工程师/.test(rank)) return '实验/工程';
  if (/助教/.test(rank)) return '助教';
  return '其他';
}
