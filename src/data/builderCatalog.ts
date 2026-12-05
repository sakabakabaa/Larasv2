import {
  ActivityElement,
  ActivityElementType,
  Assignment,
  AssignmentCategory,
  Lesson,
} from '../types/lms';

export type WidgetCategory = 'content' | 'study' | 'questions' | 'writing';

export interface BuilderWidgetMeta {
  type: ActivityElementType;
  label: string;
  shortLabel: string;
  description: string;
  category: WidgetCategory;
  defaultPoints: number;
  defaultMinutes: number;
}

export const WIDGET_CATEGORIES: { id: WidgetCategory; label: string }[] = [
  { id: 'content', label: 'Content & Media' },
  { id: 'study', label: 'Interactive Study' },
  { id: 'questions', label: 'Auto-Graded Quizzes' },
  { id: 'writing', label: 'Responses & Polls' },
];

export const BUILDER_WIDGETS: BuilderWidgetMeta[] = [
  // Content & Media
  {
    type: 'text',
    label: 'Text & Instructions',
    shortLabel: 'Text Block',
    description: 'Rich callout, directions, or concept overview',
    category: 'content',
    defaultPoints: 0,
    defaultMinutes: 2,
  },
  {
    type: 'passage',
    label: 'Reading Passage',
    shortLabel: 'Passage',
    description: 'Highlighted excerpt or primary source text',
    category: 'content',
    defaultPoints: 0,
    defaultMinutes: 4,
  },
  {
    type: 'image',
    label: 'Image',
    shortLabel: 'Image',
    description: 'Diagram, chart, or visual figure with alt text',
    category: 'content',
    defaultPoints: 0,
    defaultMinutes: 2,
  },
  {
    type: 'video',
    label: 'Video',
    shortLabel: 'Video',
    description: 'Lecture clip or guided demonstration',
    category: 'content',
    defaultPoints: 0,
    defaultMinutes: 5,
  },
  {
    type: 'audio',
    label: 'Audio',
    shortLabel: 'Audio',
    description: 'Listening prompt or pronunciation clip',
    category: 'content',
    defaultPoints: 0,
    defaultMinutes: 3,
  },
  {
    type: 'link_file',
    label: 'Link / File',
    shortLabel: 'Link & File',
    description: 'External reference URL or downloadable resource',
    category: 'content',
    defaultPoints: 0,
    defaultMinutes: 2,
  },
  {
    type: 'code_math',
    label: 'Code / Math Formula',
    shortLabel: 'Code & Math',
    description: 'Formatted code snippet or LaTeX formula with optional student input',
    category: 'content',
    defaultPoints: 0,
    defaultMinutes: 4,
  },

  // Interactive Study
  {
    type: 'explainer',
    label: 'Interactive Explainer',
    shortLabel: 'Step Guide',
    description: 'Step-by-step interactive concept walkthrough',
    category: 'study',
    defaultPoints: 0,
    defaultMinutes: 4,
  },
  {
    type: 'flashcards',
    label: 'Flashcard Deck',
    shortLabel: 'Flashcards',
    description: 'Flip-card active recall deck with shuffle and mastery tracker',
    category: 'study',
    defaultPoints: 0,
    defaultMinutes: 4,
  },
  {
    type: 'accordion',
    label: 'Collapsible Accordion',
    shortLabel: 'Accordion',
    description: 'Expandable concept sections, FAQs, or progressive hints',
    category: 'study',
    defaultPoints: 0,
    defaultMinutes: 3,
  },
  {
    type: 'hotspot',
    label: 'Image Hotspot',
    shortLabel: 'Hotspot',
    description: 'Annotated diagram pins or clickable visual quiz targets',
    category: 'study',
    defaultPoints: 0,
    defaultMinutes: 3,
  },

  // Auto-Graded Quizzes
  {
    type: 'mcq',
    label: 'Multiple Choice',
    shortLabel: 'Multiple Choice',
    description: 'Auto-graded single-select quiz question',
    category: 'questions',
    defaultPoints: 10,
    defaultMinutes: 2,
  },
  {
    type: 'multi_select',
    label: 'Multi-Select Quiz',
    shortLabel: 'Multi-Select',
    description: 'Select all correct options with optional partial credit',
    category: 'questions',
    defaultPoints: 10,
    defaultMinutes: 3,
  },
  {
    type: 'gap_fill',
    label: 'Gap-Fill Sentence',
    shortLabel: 'Fill Blanks',
    description: 'Complete missing terms using ___ blanks',
    category: 'questions',
    defaultPoints: 10,
    defaultMinutes: 3,
  },
  {
    type: 'sort_list',
    label: 'Sorting List',
    shortLabel: 'Order Steps',
    description: 'Arrange steps or stages in the right sequence',
    category: 'questions',
    defaultPoints: 10,
    defaultMinutes: 3,
  },
  {
    type: 'pair_match',
    label: 'Pairing Match',
    shortLabel: 'Match Pairs',
    description: 'Connect terms with matching definitions',
    category: 'questions',
    defaultPoints: 10,
    defaultMinutes: 3,
  },
  {
    type: 'categorize',
    label: 'Categorize / True-False',
    shortLabel: 'Categorize',
    description: 'Sort cards into named buckets or True/False groups',
    category: 'questions',
    defaultPoints: 10,
    defaultMinutes: 3,
  },

  // Responses & Polls
  {
    type: 'short_answer',
    label: 'Short Answer',
    shortLabel: 'Short Answer',
    description: 'Concise text response with reference key',
    category: 'writing',
    defaultPoints: 10,
    defaultMinutes: 3,
  },
  {
    type: 'writing',
    label: 'Short / Long Writing',
    shortLabel: 'Essay / Write',
    description: 'Extended response with live word counter',
    category: 'writing',
    defaultPoints: 15,
    defaultMinutes: 8,
  },
  {
    type: 'reflection',
    label: 'Reflection',
    shortLabel: 'Reflection',
    description: 'Quick personal takeaway or muddiest point',
    category: 'writing',
    defaultPoints: 5,
    defaultMinutes: 3,
  },
  {
    type: 'likert_poll',
    label: 'Rating Scale / Poll',
    shortLabel: 'Scale & Poll',
    description: 'Confidence check, Likert matrix, or quick class pulse poll',
    category: 'writing',
    defaultPoints: 5,
    defaultMinutes: 2,
  },
  {
    type: 'file_upload',
    label: 'File, Photo & Audio',
    shortLabel: 'Media Upload',
    description: 'Collect student PDFs, handwritten photos, or voice notes',
    category: 'writing',
    defaultPoints: 10,
    defaultMinutes: 5,
  },
  {
    type: 'read_confirm',
    label: 'Read Confirmation',
    shortLabel: 'Checkpoint',
    description: 'Simple checkbox verifying student review',
    category: 'writing',
    defaultPoints: 5,
    defaultMinutes: 1,
  },
];

let uidCounter = 1;
export function makeElementId(prefix = 'el'): string {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter.toString(36)}`;
}

export function createDefaultElement(
  type: ActivityElementType,
  layoutWidth: 'full' | 'half' = 'full'
): ActivityElement {
  const meta = BUILDER_WIDGETS.find((w) => w.type === type);
  const base: ActivityElement = {
    id: makeElementId('el'),
    type,
    title: meta?.label ?? 'New Block',
    instruction: 'Follow the prompt below.',
    instructionDe: 'Folgen Sie der untenstehenden Anweisung.',
    showGerman: false,
    plannedMinutes: meta?.defaultMinutes ?? 3,
    points: meta?.defaultPoints ?? 0,
    layoutWidth,
  };

  switch (type) {
    case 'text':
      return {
        ...base,
        title: 'Key Concept Overview',
        instruction: 'Read the key takeaways before continuing.',
        bodyText:
          'Summarize the core concept, formula, or background context students need before attempting the interactive section.',
      };
    case 'passage':
      return {
        ...base,
        title: 'Reading Excerpt',
        instruction: 'Read the passage carefully and note the main argument.',
        passageText:
          'Paste a short primary source excerpt, case study paragraph, or research abstract here for students to analyze.',
      };
    case 'image':
      return {
        ...base,
        title: 'Visual Diagram',
        instruction: 'Inspect the diagram and identify the primary relationship.',
        mediaName: 'concept_diagram.png',
        altText: 'Diagram illustrating the core workflow steps',
      };
    case 'video':
      return {
        ...base,
        title: 'Guided Video Clip',
        instruction: 'Watch this short walkthrough before answering.',
        mediaName: 'lecture_clip.mp4',
      };
    case 'audio':
      return {
        ...base,
        title: 'Audio Prompt',
        instruction: 'Listen closely and note the key terms mentioned.',
        mediaName: 'audio_prompt.mp3',
      };
    case 'link_file':
      return {
        ...base,
        title: 'Reference Resource',
        instruction: 'Open the linked guide or dataset to support your work.',
        linkLabel: 'Open Course Reference',
        linkUrl: 'https://example.edu/course-resource',
      };
    case 'code_math':
      return {
        ...base,
        title: 'Formula / Code Reference',
        instruction: 'Inspect the expression below and trace how each term contributes.',
        stemMode: 'math',
        codeLanguage: 'python',
        codeSnippet: 'def normalize(values):\n    total = sum(values)\n    return [v / total for v in values]\n',
        formulaLatex: '\\bar{x} = \\frac{1}{n} \\sum_{i=1}^{n} x_i',
        allowStudentResponse: false,
      };
    case 'explainer':
      return {
        ...base,
        title: 'Step-by-Step Walkthrough',
        instruction: 'Step through each stage to see how the method works.',
        explainerSteps: [
          { heading: '1. Frame the problem', detail: 'Define the target variable and constraints clearly.' },
          { heading: '2. Apply the method', detail: 'Run the core procedure on a clean sample.' },
          { heading: '3. Verify the result', detail: 'Check edge cases and interpret the output.' },
        ],
      };
    case 'flashcards':
      return {
        ...base,
        title: 'Active Recall Flashcards',
        instruction: 'Click or press Space to flip each card and track which concepts you have mastered.',
        flashcards: [
          {
            id: makeElementId('fc'),
            front: 'Formative Assessment',
            back: 'Low-stakes checks during learning used to guide teaching and give timely feedback.',
            hint: 'Happens while learning is still in progress',
          },
          {
            id: makeElementId('fc'),
            front: 'Summative Assessment',
            back: 'End-of-unit evaluation measuring mastery against target learning outcomes.',
            hint: 'Summarizes achievement at the end of a module',
          },
          {
            id: makeElementId('fc'),
            front: 'Retrieval Practice',
            back: 'Actively recalling information from memory to strengthen long-term retention.',
          },
        ],
      };
    case 'accordion':
      return {
        ...base,
        title: 'Key Concept Breakdown',
        instruction: 'Expand each section to explore examples, edge cases, and study notes.',
        accordionAllowMultiple: false,
        accordionItems: [
          {
            id: makeElementId('acc'),
            heading: 'Core Definition & Scope',
            body: 'State the foundational definition clearly and explain when this principle applies in practice.',
          },
          {
            id: makeElementId('acc'),
            heading: 'Worked Example',
            body: 'Walk through a concrete example step-by-step so learners can see the rule in action.',
          },
          {
            id: makeElementId('acc'),
            heading: 'Common Misconceptions',
            body: 'Highlight the most frequent mistake students make and how to verify their work.',
          },
        ],
      };
    case 'hotspot':
      return {
        ...base,
        title: 'Interactive Visual Hotspot',
        instruction: 'Click the numbered markers on the diagram to inspect each region.',
        hotspotMode: 'explore',
        altText: 'Annotated course diagram with interactive regions',
        hotspots: [
          {
            id: makeElementId('hs'),
            label: 'Primary Input Stage',
            detail: 'Raw observations enter here before preprocessing and validation.',
            xPct: 28,
            yPct: 45,
            radiusPct: 9,
            isTarget: true,
          },
          {
            id: makeElementId('hs'),
            label: 'Core Processing Unit',
            detail: 'Applies the main transformation and logs intermediate metrics.',
            xPct: 68,
            yPct: 52,
            radiusPct: 9,
            isTarget: false,
          },
        ],
      };
    case 'mcq':
      return {
        ...base,
        title: 'Quick Concept Check',
        instruction: 'Select the best answer from the choices below.',
        options: ['Option A — Core principle', 'Option B — Alternative case', 'Option C — Edge condition'],
        correctOptionIndex: 0,
        explanation: 'Option A directly satisfies the primary condition discussed in class.',
      };
    case 'multi_select':
      return {
        ...base,
        title: 'Select All That Apply',
        instruction: 'Check every statement that accurately describes the concept.',
        options: [
          'Core principle supported by evidence',
          'Second valid property under standard conditions',
          'Common misconception (incorrect)',
          'Unrelated boundary case (incorrect)',
        ],
        correctOptionIndices: [0, 1],
        partialCredit: true,
        explanation: 'Both the first and second options are essential conditions.',
      };
    case 'short_answer':
      return {
        ...base,
        title: 'Short Explanation',
        instruction: 'Answer concisely in 1–2 sentences.',
        answerKeyText: 'Reference key idea expected in a complete response.',
      };
    case 'gap_fill':
      return {
        ...base,
        title: 'Lückentext ergänzen',
        instruction: 'Fill in each blank with the correct German word.',
        gapTemplate: 'Ich ___ aus Indonesien und ___ Deutsch an der Universität.',
        gapAnswers: ['komme', 'lerne'],
      };
    case 'sort_list':
      return {
        ...base,
        title: 'Sätze oder Dialog ordnen',
        instruction: 'Move the dialogue steps into the correct sequence from first to last.',
        sortItems: ['Guten Tag! Wie heißen Sie?', 'Ich heiße Maya. Und Sie?', 'Freut mich, Maya!'],
      };
    case 'pair_match':
      return {
        ...base,
        title: 'Wortschatz zuordnen',
        instruction: 'Pair each German word on the left with its matching Indonesian meaning.',
        pairs: [
          { left: 'der Bahnhof', right: 'Stasiun kereta api' },
          { left: 'die Fahrkarte', right: 'Tiket perjalanan' },
        ],
      };
    case 'categorize': {
      const catA = makeElementId('cat');
      const catB = makeElementId('cat');
      return {
        ...base,
        title: 'Classify the Statements',
        instruction: 'Assign each card to the bucket where it belongs.',
        categories: [
          { id: catA, label: 'True / Valid' },
          { id: catB, label: 'False / Invalid' },
        ],
        categorizeItems: [
          { id: makeElementId('ci'), text: 'Increasing sample size reduces standard error.', categoryId: catA },
          { id: makeElementId('ci'), text: 'Correlation always proves direct causation.', categoryId: catB },
          { id: makeElementId('ci'), text: 'Random assignment helps control confounding bias.', categoryId: catA },
        ],
      };
    }
    case 'writing':
      return {
        ...base,
        title: 'Applied Written Response',
        instruction: 'Write a clear, evidence-backed response addressing the prompt.',
        minWords: 60,
      };
    case 'reflection':
      return {
        ...base,
        title: 'Quick Reflection',
        instruction: 'What is one takeaway you feel confident about, and one question still open?',
      };
    case 'likert_poll':
      return {
        ...base,
        title: 'Confidence & Understanding Check',
        instruction: 'Rate how confident you feel applying today’s concept.',
        scaleMin: 1,
        scaleMax: 5,
        scaleMinLabel: 'Need more review',
        scaleMaxLabel: 'Fully confident',
        scaleStatements: [],
      };
    case 'file_upload':
      return {
        ...base,
        title: 'Submit Work Sample or Voice Note',
        instruction: 'Upload a PDF/document, snap a photo of your handwritten derivation, or record a brief audio explanation.',
        acceptedMediaKinds: ['document', 'image', 'audio'],
        maxUploadMb: 10,
      };
    case 'read_confirm':
      return {
        ...base,
        title: 'Completion Checkpoint',
        instruction: 'Confirm once you have reviewed all materials above.',
      };
  }
}

export interface BuilderTemplate {
  id: string;
  name: string;
  tagline: string;
  recommendedFor: 'lesson' | 'assignment' | 'live_class' | 'any';
  hasTwoCol: boolean;
  /** How the built elements split into activities (sizes must sum to the element count). */
  groups?: { title: string; titleDe?: string; count: number }[];
  defaultCategory?: AssignmentCategory;
  defaultPoints?: number;
  defaultRubric?: {
    title: string;
    maxPoints: number;
    exemplary?: string;
    proficient?: string;
    developing?: string;
  }[];
  build: () => ActivityElement[];
}

export const BUILDER_TEMPLATES: BuilderTemplate[] = [
  {
    id: 'tpl-two-part-writing',
    name: 'Two-Part Writing Task (TP)',
    tagline: 'Part 1: Information gathering passage & questions + Part 2: Extended writing (Textproduktion)',
    recommendedFor: 'assignment',
    hasTwoCol: false,
    defaultCategory: 'Essays',
    defaultPoints: 100,
    defaultRubric: [
      {
        title: 'Task Fulfillment & Content',
        maxPoints: 40,
        exemplary: 'Addresses all prompts thoroughly using accurate details from Part 1.',
        proficient: 'Addresses main prompts clearly with minor omissions.',
        developing: 'Partially addresses prompts or misses key source facts.',
      },
      {
        title: 'Structure & Coherence',
        maxPoints: 30,
        exemplary: 'Clear paragraphing, logical progression, and natural transitions.',
        proficient: 'Mostly well-organized with occasional abrupt shifts.',
        developing: 'Disorganized structure or weak paragraph links.',
      },
      {
        title: 'Language Accuracy & Vocabulary',
        maxPoints: 30,
        exemplary: 'Varied vocabulary and strong grammatical control throughout.',
        proficient: 'Appropriate vocabulary with minor grammatical slips.',
        developing: 'Frequent errors that impede clarity.',
      },
    ],
    groups: [
      { title: 'Part 1: Information Gathering', titleDe: 'Teil 1: Informationsbeschaffung', count: 2 },
      { title: 'Part 2: Textproduktion', titleDe: 'Teil 2: Textproduktion', count: 1 },
    ],
    build: () => [
      {
        ...createDefaultElement('passage', 'full'),
        title: 'Source Text & Context',
        instruction: 'Read the source text carefully and extract the key facts needed for your response.',
        points: 0,
      },
      {
        ...createDefaultElement('short_answer', 'full'),
        title: 'Key Facts Extraction',
        instruction: 'Summarize the three main points from the source text in your own words.',
        points: 30,
      },
      {
        ...createDefaultElement('writing', 'full'),
        title: 'Textproduktion',
        instruction: 'Using the facts from Part 1, compose a structured written response addressing all guiding questions.',
        minWords: 120,
        points: 70,
      },
    ],
  },
  {
    id: 'tpl-auto-quiz',
    name: 'Auto-Graded Quiz',
    tagline: 'Multiple choice, gap-fill blanks, and pairing match with instant objective scoring',
    recommendedFor: 'assignment',
    hasTwoCol: true,
    defaultCategory: 'Quizzes',
    defaultPoints: 30,
    defaultRubric: [],
    groups: [
      { title: 'Part 1: Core Concepts', titleDe: 'Teil 1: Grundkonzepte', count: 2 },
      { title: 'Part 2: Matching Check', titleDe: 'Teil 2: Zuordnung', count: 1 },
    ],
    build: () => [
      {
        ...createDefaultElement('mcq', 'half'),
        title: 'Question 1: Concept Check',
        points: 10,
      },
      {
        ...createDefaultElement('gap_fill', 'half'),
        title: 'Question 2: Complete the Sentence',
        points: 10,
      },
      {
        ...createDefaultElement('pair_match', 'full'),
        title: 'Question 3: Match Key Terms',
        points: 10,
      },
    ],
  },
  {
    id: 'tpl-blank-assignment',
    name: 'Blank Assignment',
    tagline: 'Minimal single-section overview and response block ready to customize',
    recommendedFor: 'assignment',
    hasTwoCol: false,
    defaultCategory: 'Assignments',
    defaultPoints: 100,
    defaultRubric: [
      {
        title: 'Overall Quality & Accuracy',
        maxPoints: 100,
        exemplary: 'Thorough, accurate, and clearly structured response.',
        proficient: 'Meets core requirements with minor gaps.',
        developing: 'Incomplete or needs further revision.',
      },
    ],
    groups: [{ title: 'Part 1: Assignment Task', titleDe: 'Teil 1: Aufgabe', count: 2 }],
    build: () => [
      {
        ...createDefaultElement('text', 'full'),
        title: 'Task Instructions',
        instruction: 'Read the prompt and requirements before drafting your answer.',
        bodyText: 'Outline the core objective, scope, and deliverables for this assignment.',
        points: 0,
      },
      {
        ...createDefaultElement('writing', 'full'),
        title: 'Your Response',
        instruction: 'Write your complete answer below.',
        minWords: 60,
        points: 100,
      },
    ],
  },
  {
    id: 'tpl-interactive-lesson',
    name: 'Interactive Lesson',
    tagline: 'Overview + 2-column reading & checkpoint + quick MCQ check',
    recommendedFor: 'lesson',
    hasTwoCol: true,
    groups: [{ title: 'Context', titleDe: 'Kontext', count: 1 }, { title: 'Read & explore', titleDe: 'Lesen & erkunden', count: 2 }, { title: 'Check & continue', titleDe: 'Prüfen & weiter', count: 2 }],
    build: () => [
      {
        ...createDefaultElement('text', 'full'),
        title: 'Lesson Goals & Context',
        instruction: 'Review what we will cover in this lesson.',
        bodyText:
          'By the end of this lesson you will understand the core framework, recognize common pitfalls, and apply the concept on a short check-in.',
      },
      {
        ...createDefaultElement('passage', 'half'),
        title: 'Core Reading',
        instruction: 'Highlight the key definition as you read.',
      },
      {
        ...createDefaultElement('explainer', 'half'),
        title: '3-Step Breakdown',
        instruction: 'Click through each step alongside the reading.',
      },
      {
        ...createDefaultElement('mcq', 'full'),
        title: 'Check Your Understanding',
        points: 10,
      },
      {
        ...createDefaultElement('read_confirm', 'full'),
        title: 'Ready to Move On',
        points: 0,
      },
    ],
  },
  {
    id: 'tpl-quick-quiz',
    name: 'Quick Concept Quiz',
    tagline: '2-column MCQ & gap-fill warm-up followed by pairing match',
    recommendedFor: 'live_class',
    hasTwoCol: true,
    groups: [{ title: 'Recall', titleDe: 'Wiedergabe', count: 2 }, { title: 'Apply', titleDe: 'Anwenden', count: 2 }],
    build: () => [
      {
        ...createDefaultElement('mcq', 'half'),
        title: 'Question 1: Core Principle',
        points: 10,
      },
      {
        ...createDefaultElement('gap_fill', 'half'),
        title: 'Question 2: Key Terminology',
        points: 10,
      },
      {
        ...createDefaultElement('pair_match', 'full'),
        title: 'Question 3: Concept Matching',
        points: 10,
      },
      {
        ...createDefaultElement('short_answer', 'full'),
        title: 'Question 4: Apply in Your Own Words',
        points: 10,
      },
    ],
  },
  {
    id: 'tpl-hands-on-lab',
    name: 'Hands-On Lab Worksheet',
    tagline: 'Dataset link + step ordering + side-by-side analysis & reflection',
    recommendedFor: 'assignment',
    hasTwoCol: true,
    groups: [{ title: 'Setup', titleDe: 'Vorbereitung', count: 1 }, { title: 'Pipeline check', titleDe: 'Pipeline prüfen', count: 1 }, { title: 'Write-up', titleDe: 'Auswertung', count: 2 }],
    build: () => [
      {
        ...createDefaultElement('link_file', 'full'),
        title: 'Lab Dataset & Starter Notebook',
        linkLabel: 'Download Lab Starter Files',
        linkUrl: 'https://example.edu/lab-starter',
      },
      {
        ...createDefaultElement('sort_list', 'full'),
        title: 'Part 1: Verify Your Experimental Pipeline',
        points: 10,
      },
      {
        ...createDefaultElement('writing', 'half'),
        title: 'Part 2: Findings & Interpretation',
        minWords: 80,
        points: 20,
      },
      {
        ...createDefaultElement('reflection', 'half'),
        title: 'Part 3: Limitations & Next Steps',
        points: 10,
      },
    ],
  },
  {
    id: 'tpl-guided-writing',
    name: 'Guided Writing Assignment',
    tagline: 'Primary source passage + structured essay prompt + self-check',
    recommendedFor: 'assignment',
    hasTwoCol: false,
    groups: [{ title: 'Read the source', titleDe: 'Quelle lesen', count: 1 }, { title: 'Write & submit', titleDe: 'Schreiben & abgeben', count: 2 }],
    build: () => [
      {
        ...createDefaultElement('passage', 'full'),
        title: 'Source Material',
        instruction: 'Use direct evidence from this excerpt in your argument.',
      },
      {
        ...createDefaultElement('writing', 'full'),
        title: 'Structured Analysis Essay',
        instruction: 'Present a clear thesis supported by at least two specific examples.',
        minWords: 150,
        points: 30,
      },
      {
        ...createDefaultElement('read_confirm', 'full'),
        title: 'Submission Checklist Confirmed',
        instruction: 'I have reviewed my citations and proofread my draft.',
        points: 0,
      },
    ],
  },
  {
    id: 'tpl-media-split',
    name: 'Media + Reflection Split',
    tagline: 'Clean 2-column visual diagram paired directly beside response prompt',
    recommendedFor: 'any',
    hasTwoCol: true,
    groups: [{ title: 'Observe', titleDe: 'Beobachten', count: 2 }],
    build: () => [
      {
        ...createDefaultElement('image', 'half'),
        title: 'Reference Figure',
        instruction: 'Examine the visual closely before writing.',
      },
      {
        ...createDefaultElement('short_answer', 'half'),
        title: 'Observation Prompt',
        instruction: 'Describe the main trend or pattern shown on the left.',
        points: 10,
      },
    ],
  },
  {
    id: 'tpl-concept-exploration',
    name: 'Interactive Concept Exploration',
    tagline: 'Overview + flashcards + collapsible breakdown + formula/code block + confidence poll',
    recommendedFor: 'lesson',
    hasTwoCol: true,
    groups: [
      { title: 'Study & Explore', titleDe: 'Lernen & Entdecken', count: 3 },
      { title: 'Formula & Check-In', titleDe: 'Formel & Check-In', count: 2 },
    ],
    build: () => [
      {
        ...createDefaultElement('text', 'full'),
        title: 'Module Overview',
        instruction: 'Review the learning objectives before exploring the study cards.',
        points: 0,
      },
      {
        ...createDefaultElement('flashcards', 'half'),
        title: 'Key Concept Flashcards',
        points: 0,
      },
      {
        ...createDefaultElement('accordion', 'half'),
        title: 'Deep-Dive Reference',
        points: 0,
      },
      {
        ...createDefaultElement('code_math', 'full'),
        title: 'Core Formula / Worked Snippet',
        points: 0,
      },
      {
        ...createDefaultElement('likert_poll', 'full'),
        title: 'Confidence Pulse Check',
        points: 0,
      },
    ],
  },
  {
    id: 'tpl-active-checkin',
    name: 'Active Live Check-In',
    tagline: 'Multi-select quiz + categorize/True-False + confidence rating poll + optional media note',
    recommendedFor: 'live_class',
    hasTwoCol: true,
    groups: [
      { title: 'Quick Concept Checks', titleDe: 'Schnelltest', count: 2 },
      { title: 'Class Pulse & Response', titleDe: 'Stimmungsbild & Antwort', count: 2 },
    ],
    build: () => [
      {
        ...createDefaultElement('multi_select', 'half'),
        title: 'Check 1: Select All Valid Statements',
        points: 10,
      },
      {
        ...createDefaultElement('categorize', 'half'),
        title: 'Check 2: True or False Sorting',
        points: 10,
      },
      {
        ...createDefaultElement('likert_poll', 'full'),
        title: 'Live Confidence Rating',
        points: 5,
      },
      {
        ...createDefaultElement('file_upload', 'full'),
        title: 'Optional Photo or Voice Explanation',
        points: 0,
      },
    ],
  },
];

export function hydrateLessonToElements(lesson: Lesson): ActivityElement[] {
  if (lesson.elements && lesson.elements.length > 0) {
    return lesson.elements;
  }
  const blocks: ActivityElement[] = [];
  if (lesson.contentBlocks.length > 0) {
    blocks.push({
      id: makeElementId('les-txt'),
      type: 'text',
      title: lesson.title,
      instruction: lesson.summary || 'Read through the core lesson notes below.',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 5,
      points: 0,
      layoutWidth: 'full',
      bodyText: lesson.contentBlocks.join('\n\n'),
    });
  }
  if (lesson.slides && lesson.slides.length > 0) {
    blocks.push({
      id: makeElementId('les-exp'),
      type: 'explainer',
      title: 'Slide Deck Walkthrough',
      instruction: 'Step through the key slides from this lesson.',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 4,
      points: 0,
      layoutWidth: 'full',
      explainerSteps: lesson.slides.map((s) => ({
        heading: s.title,
        detail: s.points.join(' · '),
      })),
    });
  }
  if (lesson.attachments.length > 0) {
    lesson.attachments.forEach((att) => {
      blocks.push({
        id: makeElementId('les-att'),
        type: 'link_file',
        title: att.name,
        instruction: `Reference resource (${att.size}).`,
        instructionDe: '',
        showGerman: false,
        plannedMinutes: 2,
        points: 0,
        layoutWidth: 'full',
        linkLabel: `Download ${att.name}`,
        linkUrl: 'https://larasv2.test/materials',
      });
    });
  }
  blocks.push({
    ...createDefaultElement('read_confirm', 'full'),
    title: 'Lesson Completion Check',
    points: 0,
  });
  return blocks;
}

export function hydrateAssignmentToElements(assignment: Assignment): ActivityElement[] {
  if (assignment.elements && assignment.elements.length > 0) {
    return assignment.elements;
  }
  // Newly created unpublished draft with no brief/elements starts cleanly on the empty builder canvas.
  const hasOnlyEmptyOrPlaceholderInstructions =
    assignment.instructions.length === 0 ||
    (assignment.instructions.length === 1 &&
      assignment.instructions[0]?.trim() === 'Hand in your response before the deadline.');
  if (
    !assignment.published &&
    !assignment.brief.trim() &&
    hasOnlyEmptyOrPlaceholderInstructions
  ) {
    return [];
  }
  const blocks: ActivityElement[] = [
    {
      id: makeElementId('asg-brief'),
      type: 'text',
      title: 'Assignment Brief',
      instruction: 'Review the goal and deliverable expectations carefully.',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 3,
      points: 0,
      layoutWidth: 'full',
      bodyText: [
        assignment.brief,
        assignment.instructions.length > 0
          ? assignment.instructions.map((st, idx) => `${idx + 1}. ${st}`).join('\n')
          : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
    {
      id: makeElementId('asg-write'),
      type: 'writing',
      title: 'Your Submission Response',
      instruction: 'Draft your complete solution or analysis below.',
      instructionDe: '',
      showGerman: false,
      plannedMinutes: 15,
      points: assignment.points,
      layoutWidth: 'full',
      minWords: 100,
    },
  ];
  return blocks;
}

/**
 * Groups sequential elements into visual rows:
 * - 'full' elements always occupy their own 1-column row.
 * - Consecutive 'half' elements pair up into 2-column rows (2 per row).
 */
export interface CanvasRow {
  id: string;
  isTwoCol: boolean;
  items: { element: ActivityElement; index: number }[];
}

export function groupElementsIntoRows(elements: ActivityElement[]): CanvasRow[] {
  const rows: CanvasRow[] = [];
  let i = 0;
  while (i < elements.length) {
    const current = elements[i];
    const isHalf = current.layoutWidth === 'half';
    const next = elements[i + 1];
    if (isHalf && next && next.layoutWidth === 'half') {
      rows.push({
        id: `row-${current.id}-${next.id}`,
        isTwoCol: true,
        items: [
          { element: current, index: i },
          { element: next, index: i + 1 },
        ],
      });
      i += 2;
    } else if (isHalf) {
      rows.push({
        id: `row-${current.id}`,
        isTwoCol: true,
        items: [{ element: current, index: i }],
      });
      i += 1;
    } else {
      rows.push({
        id: `row-${current.id}`,
        isTwoCol: false,
        items: [{ element: current, index: i }],
      });
      i += 1;
    }
  }
  return rows;
}
