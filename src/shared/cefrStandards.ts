import type { CefrLevel, CefrSkill, GradingStandard } from '../types/lms';

export const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const CEFR_SKILLS: CefrSkill[] = ['reading', 'writing', 'listening', 'speaking'];

const SKILL_LABELS_EN: Record<CefrSkill, string> = {
  reading: 'Reading',
  writing: 'Writing',
  listening: 'Listening',
  speaking: 'Speaking',
};

const SKILL_LABELS_ID: Record<CefrSkill, string> = {
  reading: 'Membaca',
  writing: 'Menulis',
  listening: 'Menyimak',
  speaking: 'Berbicara',
};

interface CefrEntrySeed {
  level: CefrLevel;
  skill: CefrSkill;
  descriptionEn: string;
  descriptionId: string;
  descriptors: string[];
  descriptorsId: string[];
}

const CEFR_SEEDS: CefrEntrySeed[] = [
  // A1
  {
    level: 'A1',
    skill: 'reading',
    descriptionEn: 'Can understand very short, simple texts a single phrase at a time, picking up familiar names, words and basic phrases.',
    descriptionId: 'Dapat memahami teks sangat pendek dan sederhana frasa demi frasa dengan mengenali nama, kata, dan ungkapan dasar yang familier.',
    descriptors: [
      'Recognises familiar names, words, and basic everyday signs or notices.',
      'Understands short, simple messages on postcards, forms, or greetings with visual support.',
      'Follows very short, simple written directions when supported by clear cues.',
    ],
    descriptorsId: [
      'Mengenali nama, kata, dan rambu atau pengumuman sehari-hari yang familier.',
      'Memahami pesan singkat dan sederhana pada kartu pos, formulir, atau sapaan dengan bantuan konteks.',
      'Mengikuti petunjuk tertulis yang sangat singkat dan jelas.',
    ],
  },
  {
    level: 'A1',
    skill: 'writing',
    descriptionEn: 'Can write simple isolated phrases and sentences about personal details, routines, and immediate needs.',
    descriptionId: 'Dapat menulis frasa dan kalimat tunggal sederhana tentang informasi pribadi, rutinitas, dan kebutuhan langsung.',
    descriptors: [
      'Writes simple phrases and sentences linked with basic connectors like "and" or "then".',
      'Completes basic forms with personal details (name, address, nationality, dates).',
      'Produces short greetings, postcards, or brief personal introductions with formulaic expressions.',
    ],
    descriptorsId: [
      'Menulis frasa dan kalimat sederhana dengan kata penghubung dasar seperti "dan" atau "lalu".',
      'Mengisi formulir dasar dengan data pribadi (nama, alamat, kewarganegaraan, tanggal).',
      'Menyusun sapaan singkat, kartu pos, atau perkenalan diri sederhana dengan pola baku.',
    ],
  },
  {
    level: 'A1',
    skill: 'listening',
    descriptionEn: 'Can follow speech that is very slow and carefully articulated, with long pauses to assimilate meaning.',
    descriptionId: 'Dapat mengikuti tuturan yang sangat lambat dan jelas artikulasinya dengan jeda panjang untuk mencerna makna.',
    descriptors: [
      'Recognises concrete everyday words, numbers, times, and prices when spoken slowly.',
      'Understands simple, direct personal questions and basic classroom instructions.',
      'Follows short, clearly articulated announcements containing familiar vocabulary.',
    ],
    descriptorsId: [
      'Mengenali kata benda sehari-hari, angka, waktu, dan harga bila diucapkan perlahan.',
      'Memahami pertanyaan pribadi sederhana dan instruksi kelas dasar.',
      'Mengikuti pengumuman pendek yang diucapkan jelas dengan kosakata familier.',
    ],
  },
  {
    level: 'A1',
    skill: 'speaking',
    descriptionEn: 'Can produce simple, mainly isolated phrases about people, places, and everyday routines with pauses.',
    descriptionId: 'Dapat menghasilkan frasa sederhana tentang orang, tempat, dan kegiatan sehari-hari meskipun masih disertai jeda.',
    descriptors: [
      'Introduces self and others using rehearsed, simple sentence frames.',
      'Asks and answers basic questions about personal details, times, and immediate needs.',
      'Pronounces a limited repertoire of learnt words intelligibly with occasional repetition.',
    ],
    descriptorsId: [
      'Memperkenalkan diri dan orang lain memakai pola kalimat dasar yang terlatih.',
      'Bertanya dan menjawab pertanyaan sederhana seputar data pribadi, waktu, dan kebutuhan harian.',
      'Melafalkan kosakata terbatas secara cukup dipahami meski sesekali memerlukan pengulangan.',
    ],
  },

  // A2
  {
    level: 'A2',
    skill: 'reading',
    descriptionEn: 'Can understand short, simple texts on familiar matters using high-frequency everyday or study-related language.',
    descriptionId: 'Dapat memahami teks pendek dan sederhana tentang topik familier yang menggunakan bahasa sehari-hari atau akademik dasar berfrekuensi tinggi.',
    descriptors: [
      'Locates specific predictable information in timetables, brochures, menus, and short emails.',
      'Understands short narratives and simple personal letters describing familiar events.',
      'Identifies the main topic of brief announcements, notices, and everyday instructions.',
    ],
    descriptorsId: [
      'Menemukan informasi spesifik dalam jadwal, brosur, menu, dan surel singkat.',
      'Memahami narasi singkat dan surat pribadi sederhana tentang kejadian sehari-hari.',
      'Mengidentifikasi topik utama dari pengumuman pendek dan instruksi praktis.',
    ],
  },
  {
    level: 'A2',
    skill: 'writing',
    descriptionEn: 'Can write a series of simple phrases and sentences linked with simple connectors like "and", "but", and "because".',
    descriptionId: 'Dapat menulis rangkaian frasa dan kalimat sederhana yang dihubungkan dengan konjungsi dasar seperti "dan", "tetapi", dan "karena".',
    descriptors: [
      'Describes everyday aspects of environment, past activities, and personal experiences simply.',
      'Writes short, functional notes, messages, and simple personal letters or emails.',
      'Uses basic sentence structures and common tenses accurately enough to convey clear meaning.',
    ],
    descriptorsId: [
      'Mendeskripsikan lingkungan sekitar, kegiatan lampau, dan pengalaman pribadi secara sederhana.',
      'Menulis catatan singkat, pesan fungsional, dan surel pribadi sederhana.',
      'Menggunakan struktur kalimat dan bentuk waktu dasar cukup akurat sehingga makna tetap jelas.',
    ],
  },
  {
    level: 'A2',
    skill: 'listening',
    descriptionEn: 'Can understand phrases and expressions related to areas of most immediate priority when speech is clearly and slowly articulated.',
    descriptionId: 'Dapat memahami frasa dan ungkapan terkait kebutuhan terdekat bila tuturan disampaikan dengan jelas dan cukup perlahan.',
    descriptors: [
      'Identifies the topic of discussion around familiar subjects when spoken clearly.',
      'Extracts essential information from short recorded passages on predictable everyday matters.',
      'Catches the main point in short, clear, simple announcements and directions.',
    ],
    descriptorsId: [
      'Mengidentifikasi topik percakapan pada tema familier bila disampaikan dengan jelas.',
      'Mengambil informasi pokok dari rekaman pendek tentang hal sehari-hari yang terprediksi.',
      'Menangkap inti pengumuman dan petunjuk singkat yang jelas.',
    ],
  },
  {
    level: 'A2',
    skill: 'speaking',
    descriptionEn: 'Can give a simple description or presentation of people, living conditions, daily routines, and likes/dislikes as a short series of phrases.',
    descriptionId: 'Dapat menyampaikan deskripsi atau paparan sederhana tentang orang, lingkungan, rutinitas harian, serta kesukaan dalam rangkaian kalimat pendek.',
    descriptors: [
      'Communicates in simple routine tasks requiring a direct exchange of familiar information.',
      'Handles short social exchanges and expresses basic opinions, plans, or reasons.',
      'Links ideas with basic connectors despite noticeable pauses and self-repair.',
    ],
    descriptorsId: [
      'Berkomunikasi dalam tugas rutin yang menuntut pertukaran informasi langsung.',
      'Menjalani interaksi sosial singkat serta menyatakan pendapat, rencana, atau alasan dasar.',
      'Menghubungkan gagasan dengan konjungsi dasar meski masih terdapat jeda dan perbaikan diri.',
    ],
  },

  // B1
  {
    level: 'B1',
    skill: 'reading',
    descriptionEn: 'Can read straightforward factual texts on subjects related to their field of study and interest with a satisfactory level of comprehension.',
    descriptionId: 'Dapat membaca teks faktual lugas tentang bidang studi dan minat pribadi dengan tingkat pemahaman yang memadai.',
    descriptors: [
      'Identifies main conclusions and line of argument in clearly signalled articles and essays.',
      'Scans longer texts to locate desired information and gather facts from different sections.',
      'Understands descriptions of events, feelings, and wishes in personal and semi-formal correspondence.',
    ],
    descriptorsId: [
      'Mengidentifikasi simpulan utama dan alur argumen dalam artikel atau esai yang terstruktur jelas.',
      'Memindai teks lebih panjang untuk menemukan informasi tertentu dan merangkum fakta antarbagian.',
      'Memahami uraian peristiwa, perasaan, dan harapan dalam korespondensi pribadi maupun semiformal.',
    ],
  },
  {
    level: 'B1',
    skill: 'writing',
    descriptionEn: 'Can write straightforward connected texts on a range of familiar subjects by linking shorter elements into a linear sequence.',
    descriptionId: 'Dapat menulis teks padu yang lugas tentang berbagai topik familier dengan merangkai gagasan secara runtut dan linear.',
    descriptors: [
      'Writes coherent paragraphs stating reasons, explanations, and personal viewpoints clearly.',
      'Summarises and reports factual information on routine and academic topics with clear structure.',
      'Demonstrates reasonable control of core grammar and vocabulary; errors rarely obscure intended meaning.',
    ],
    descriptorsId: [
      'Menulis paragraf padu yang memaparkan alasan, penjelasan, dan sudut pandang secara jelas.',
      'Merangkum dan melaporkan informasi faktual pada topik akademik dasar dengan struktur runtut.',
      'Menunjukkan penguasaan tata bahasa dan kosakata inti yang baik; kesalahan jarang mengaburkan makna.',
    ],
  },
  {
    level: 'B1',
    skill: 'listening',
    descriptionEn: 'Can understand straightforward factual information about common everyday or study-related topics in clearly articulated standard speech.',
    descriptionId: 'Dapat memahami informasi faktual lugas tentang topik harian atau perkuliahan dalam tuturan standar yang jelas.',
    descriptors: [
      'Follows the main points of extended lectures, talks, or discussions on familiar topics.',
      'Distinguishes general messages from specific details in interviews and clear audio reports.',
      'Follows step-by-step technical or academic instructions delivered at normal speed.',
    ],
    descriptorsId: [
      'Mengikuti poin utama kuliah, paparan, atau diskusi tentang topik yang dikenal.',
      'Membedakan pesan umum dan rincian spesifik dalam wawancara atau laporan audio.',
      'Mengikuti instruksi teknis atau akademik bertahap pada kecepatan wajar.',
    ],
  },
  {
    level: 'B1',
    skill: 'speaking',
    descriptionEn: 'Can reasonably fluently sustain a straightforward description or argument on familiar subjects as a linear sequence of points.',
    descriptionId: 'Dapat menyampaikan deskripsi atau argumen lugas dengan cukup lancar tentang topik familier secara berurutan.',
    descriptors: [
      'Explains viewpoints, plans, and actions briefly while giving reasons and examples.',
      'Enters unprepared into conversation on familiar topics and maintains interaction.',
      'Uses cohesive devices and circumlocution to keep communication moving when searching for words.',
    ],
    descriptorsId: [
      'Menjelaskan pandangan, rencana, dan tindakan beserta alasan dan contoh sederhana.',
      'Terlibat secara spontan dalam percakapan pada topik familier dan menjaga alur interaksi.',
      'Memakai penanda kohesi dan parafrase sederhana saat mencari kosakata yang tepat.',
    ],
  },

  // B2
  {
    level: 'B2',
    skill: 'reading',
    descriptionEn: 'Can read with a large degree of independence, adapting style and speed to different texts and purposes, using selective reference sources.',
    descriptionId: 'Dapat membaca secara sangat mandiri, menyesuaikan gaya dan kecepatan baca untuk beragam teks dan tujuan akademik.',
    descriptors: [
      'Analyses contemporary articles and academic texts where writers adopt particular stances or viewpoints.',
      'Quickly identifies content and relevance of news, reports, and scholarly abstracts across complex topics.',
      'Recognises implicit attitudes, contrast markers, and rhetorical organization across paragraphs.',
    ],
    descriptorsId: [
      'Menganalisis artikel kontemporer dan teks akademik yang memuat sikap atau sudut pandang penulis.',
      'Dengan cepat menilai isi dan relevansi laporan, berita, dan abstrak ilmiah pada topik kompleks.',
      'Mengenali sikap tersirat, penanda kontras, dan struktur retorika antarparagraf.',
    ],
  },
  {
    level: 'B2',
    skill: 'writing',
    descriptionEn: 'Can write clear, detailed texts on a variety of subjects, synthesising and evaluating information and arguments from several sources.',
    descriptionId: 'Dapat menulis teks yang jelas dan terperinci pada beragam topik dengan menyintesis serta mengevaluasi argumen dari beberapa sumber.',
    descriptors: [
      'Develops systematic essays or reports highlighting significant points, supporting evidence, and counter-arguments.',
      'Uses varied cohesive devices, register-appropriate phrasing, and well-controlled complex syntax.',
      'Maintains high grammatical accuracy with only occasional non-systematic slips that do not hinder clarity.',
    ],
    descriptorsId: [
      'Menyusun esai atau laporan sistematis yang menonjolkan poin penting, bukti pendukung, dan sanggahan.',
      'Menggunakan penanda kohesi bervariasi, laras bahasa yang tepat, dan kalimat kompleks yang terkendali.',
      'Menjaga ketepatan tata bahasa tinggi dengan hanya sesekali kekeliruan kecil yang tidak mengganggu kejelasan.',
    ],
  },
  {
    level: 'B2',
    skill: 'listening',
    descriptionEn: 'Can understand standard spoken language live or broadcast on both familiar and unfamiliar topics encountered in academic and professional life.',
    descriptionId: 'Dapat memahami bahasa lisan standar langsung maupun siaran pada topik familier maupun baru dalam konteks akademik dan profesional.',
    descriptors: [
      'Follows extended academic lectures and complex lines of argument when the topic is reasonably familiar.',
      'Identifies speaker viewpoints, attitudes, and supporting reasons in debates and seminars.',
      'Understands most broadcasts, podcasts, and documentaries in standard dialect.',
    ],
    descriptorsId: [
      'Mengikuti kuliah panjang dan alur argumen kompleks pada topik yang cukup dikenal.',
      'Mengidentifikasi sudut pandang, sikap, dan alasan pembicara dalam debat atau seminar.',
      'Memahami sebagian besar siaran, siniar, dan dokumenter dalam ragam bahasa standar.',
    ],
  },
  {
    level: 'B2',
    skill: 'speaking',
    descriptionEn: 'Can give clear, systematically developed descriptions and presentations with appropriate highlighting of significant points and relevant detail.',
    descriptionId: 'Dapat memberikan paparan dan presentasi yang jelas dan sistematis dengan penekanan tepat pada poin utama dan rincian relevan.',
    descriptors: [
      'Constructs reasoned arguments, weighs advantages and disadvantages, and responds to follow-up questions.',
      'Interacts with a degree of fluency and spontaneity that makes regular interaction comfortable.',
      'Self-corrects slips effectively and adjusts register for academic or professional audiences.',
    ],
    descriptorsId: [
      'Membangun argumen bernalar, menimbang kelebihan dan kekurangan, serta menjawab pertanyaan lanjutan.',
      'Berinteraksi cukup lancar dan spontan sehingga komunikasi berlangsung nyaman tanpa ketegangan.',
      'Memperbaiki kekeliruan secara mandiri dan menyesuaikan register untuk audiens akademik.',
    ],
  },

  // C1
  {
    level: 'C1',
    skill: 'reading',
    descriptionEn: 'Can understand in detail lengthy, complex texts, whether or not they relate to their own area of speciality, including finer shades of meaning.',
    descriptionId: 'Dapat memahami secara mendetail teks panjang dan kompleks, baik di dalam maupun di luar bidang keahlian, termasuk nuansa makna halus.',
    descriptors: [
      'Interprets implicit attitudes, irony, nuanced argumentation, and disciplinary terminology accurately.',
      'Synthesises complex academic literature, policy documents, and multi-layered empirical reports.',
      'Evaluates rhetorical strategy, evidence quality, and subtle distinctions between sources.',
    ],
    descriptorsId: [
      'Menafsirkan sikap tersirat, ironi, argumen bernuansa, dan istilah disiplin ilmu secara tepat.',
      'Menyintesis literatur akademik kompleks, dokumen kebijakan, dan laporan empiris berlapis.',
      'Mengevaluasi strategi retoris, kualitas bukti, dan perbedaan halus antarsumber.',
    ],
  },
  {
    level: 'C1',
    skill: 'writing',
    descriptionEn: 'Can write clear, well-structured texts on complex subjects, underlining salient issues and expanding viewpoints with precision and appropriate style.',
    descriptionId: 'Dapat menulis teks yang jernih dan terstruktur kuat tentang topik kompleks dengan menegaskan isu utama secara presisi dan bergaya tepat.',
    descriptors: [
      'Produces sophisticated academic essays, critiques, and research reports with seamless cohesion.',
      'Selects precise lexical items, idiomatic phrasing, and discourse markers suited to genre and audience.',
      'Maintains consistent grammatical mastery across complex structures with rare, minor lapses.',
    ],
    descriptorsId: [
      'Menghasilkan esai akademik, telaah kritis, dan laporan riset yang matang dengan kohesi mulus.',
      'Memilih diksi presisi, ungkapan idiomatik, dan penanda wacana sesuai genre serta pembaca.',
      'Menjaga penguasaan tata bahasa secara konsisten pada struktur kompleks dengan kekeliruan sangat jarang.',
    ],
  },
  {
    level: 'C1',
    skill: 'listening',
    descriptionEn: 'Can follow extended speech even when it is not clearly structured and when relationships are only implied rather than signalled explicitly.',
    descriptionId: 'Dapat mengikuti tuturan panjang meskipun strukturnya tidak selalu eksplisit dan hubungan antargagasan bersifat tersirat.',
    descriptors: [
      'Extracts nuanced arguments and implicit assumptions from complex lectures, panels, and symposia.',
      'Follows rapid multi-speaker discussions and identifies subtle shifts in tone or stance.',
      'Understands idiomatic expressions and colloquialisms alongside specialised academic discourse.',
    ],
    descriptorsId: [
      'Menangkap argumen bernuansa dan asumsi tersirat dalam kuliah mendalam, panel, dan simposium.',
      'Mengikuti diskusi cepat banyak pembicara serta mengenali pergeseran nada atau sikap.',
      'Memahami ungkapan idiomatik dan wacana akademik terspesialisasi.',
    ],
  },
  {
    level: 'C1',
    skill: 'speaking',
    descriptionEn: 'Can express ideas fluently and spontaneously without much obvious searching for expressions, adapting language flexibly for academic and professional purposes.',
    descriptionId: 'Dapat mengungkapkan gagasan secara fasih dan spontan tanpa pencarian kata yang kentara serta menyesuaikan bahasa secara luwes.',
    descriptors: [
      'Delivers well-structured presentations on complex topics, integrating sub-themes and rounded conclusions.',
      'Handles challenging questions, reformulates arguments precisely, and moderates seminar discourse.',
      'Demonstrates natural intonation, stress, and nuanced register control throughout extended turns.',
    ],
    descriptorsId: [
      'Menyampaikan presentasi terstruktur pada topik kompleks dengan memadukan subtema dan simpulan utuh.',
      'Menanggapi pertanyaan kritis, merumuskan ulang argumen dengan presisi, dan memandu diskusi seminar.',
      'Menunjukkan intonasi, penekanan, dan kendali laras bahasa alami sepanjang paparan.',
    ],
  },

  // C2
  {
    level: 'C2',
    skill: 'reading',
    descriptionEn: 'Can understand and interpret critically virtually all forms of the written language including abstract, structurally complex, or highly colloquial literary and scholarly works.',
    descriptionId: 'Dapat memahami dan menafsirkan secara kritis hampir semua bentuk teks tulis, termasuk karya ilmiah dan sastra yang abstrak serta sangat kompleks.',
    descriptors: [
      'Appreciates subtle stylistic, sociolinguistic, and rhetorical distinctions across genres and historical registers.',
      'Critically synthesises dense theoretical treatises, legal/policy instruments, and primary sources.',
      'Detects implicit presuppositions, ambiguity, and nuanced interplay of meaning effortlessly.',
    ],
    descriptorsId: [
      'Mengapresiasi perbedaan gaya, sosiolinguistik, dan retoris yang halus lintas genre.',
      'Menyintesis secara kritis risalah teoretis padat, dokumen kebijakan, dan sumber primer.',
      'Mendeteksi praanggapan tersirat, ambiguitas, dan permainan makna halus tanpa hambatan.',
    ],
  },
  {
    level: 'C2',
    skill: 'writing',
    descriptionEn: 'Can write clear, smoothly flowing, complex texts in an appropriate and effective style with a logical structure that helps the reader notice significant points.',
    descriptionId: 'Dapat menulis teks kompleks yang mengalir lancar dan jernih dengan gaya sangat efektif serta struktur logis yang menuntun pembaca.',
    descriptors: [
      'Crafts authoritative academic papers, critical reviews, and nuanced arguments with complete precision.',
      'Conveys finer shades of meaning accurately using rich idiomatic, rhetorical, and syntactic resources.',
      'Demonstrates near-complete grammatical and orthographic command even under high cognitive load.',
    ],
    descriptorsId: [
      'Menyusun makalah akademik otoritatif, ulasan kritis, dan argumen bernuansa dengan presisi penuh.',
      'Menyampaikan nuansa makna halus memakai kekayaan idiomatik, retoris, dan sintaksis.',
      'Menunjukkan kendali tata bahasa dan ejaan nyaris sempurna bahkan pada tugas kognitif berat.',
    ],
  },
  {
    level: 'C2',
    skill: 'listening',
    descriptionEn: 'Has no difficulty in understanding any kind of spoken language, whether live or broadcast, delivered at fast native speed.',
    descriptionId: 'Tidak mengalami kesulitan memahami segala jenis bahasa lisan langsung maupun siaran yang disampaikan pada kecepatan penutur jati.',
    descriptors: [
      'Follows specialised academic lectures and rapid debates employing dense idiom and unfamiliar accents.',
      'Perceives subtle rhetorical irony, understatement, and socio-pragmatic cues immediately.',
      'Retains and synthesises intricate multi-party spoken arguments accurately.',
    ],
    descriptorsId: [
      'Mengikuti kuliah terspesialisasi dan debat cepat dengan idiom padat serta aksen beragam.',
      'Menangkap ironi retoris, penyampaian halus, dan isyarat sosiopragmatik seketika.',
      'Merekam dan menyintesis argumen lisan banyak pihak secara akurat.',
    ],
  },
  {
    level: 'C2',
    skill: 'speaking',
    descriptionEn: 'Can convey finer shades of meaning precisely by using a wide range of modification devices and backtrack or restructure smoothly around any difficulty.',
    descriptionId: 'Dapat menyampaikan nuansa makna halus secara tepat dengan variasi ungkapan luas serta memperbaiki alur bicara tanpa terasa oleh pendengar.',
    descriptors: [
      'Presents complex scholarly arguments persuasively, tailoring register and rhetoric dynamically.',
      'Navigates nuanced cross-examination, counter-arguments, and abstract inquiry with complete ease.',
      'Uses prosody, pacing, and idiomatic subtlety with full precision and clarity.',
    ],
    descriptorsId: [
      'Mempresentasikan argumen ilmiah kompleks secara meyakinkan sambil menyesuaikan register secara dinamis.',
      'Menghadapi sanggahan kritis dan pertanyaan abstrak dengan sangat luwes.',
      'Menggunakan prosodi, tempo, dan kehalusan idiomatik secara tepat dan jernih.',
    ],
  },
];

export const BUILTIN_CEFR_STANDARDS: GradingStandard[] = CEFR_SEEDS.map((seed) => {
  const id = `cefr-${seed.level.toLowerCase()}-${seed.skill}`;
  return {
    id,
    courseId: null,
    isBuiltin: true,
    code: `CEFR ${seed.level} ${SKILL_LABELS_EN[seed.skill]}`,
    title: `CEFR ${seed.level} — ${SKILL_LABELS_EN[seed.skill]}`,
    titleId: `CEFR ${seed.level} — ${SKILL_LABELS_ID[seed.skill]}`,
    category: 'cefr',
    level: seed.level,
    skill: seed.skill,
    descriptionEn: seed.descriptionEn,
    descriptionId: seed.descriptionId,
    descriptors: seed.descriptors,
    descriptorsId: seed.descriptorsId,
  };
});

export function findBuiltinCefrStandard(id: string): GradingStandard | undefined {
  return BUILTIN_CEFR_STANDARDS.find((s) => s.id === id);
}

export function formatStandardContextText(standard: GradingStandard, language: 'en' | 'id' = 'en'): string {
  const title = language === 'id' && standard.titleId ? standard.titleId : standard.title;
  const desc = language === 'id' && standard.descriptionId ? standard.descriptionId : standard.descriptionEn;
  const items =
    language === 'id' && standard.descriptorsId && standard.descriptorsId.length > 0
      ? standard.descriptorsId
      : standard.descriptors;
  return [
    `${standard.code}: ${title}`,
    desc,
    items.length > 0 ? items.map((d) => `- ${d}`).join('\n') : '',
  ]
    .filter(Boolean)
    .join('\n');
}
