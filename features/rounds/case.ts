import type { LearningObjectType } from "@/features/learning/schema";
import {
  ROUND_CASE_ID,
  ROUND_CASE_VERSION,
  type PublicRoundPhase,
  type RoundActionTag,
  type RoundConceptId,
  type RoundEvidence,
  type RoundPhaseId,
} from "@/features/rounds/schema";

type ReviewTemplate = {
  type: LearningObjectType;
  prompt: string;
  answer: string;
  explanation: string;
};

export type RoundConcept = {
  id: RoundConceptId;
  label: string;
  evidenceIds: readonly string[];
  patterns: readonly RegExp[];
  review: ReviewTemplate;
};

export type RoundPhase = PublicRoundPhase & {
  expectedConceptIds: readonly RoundConceptId[];
  allowedConceptIds: readonly RoundConceptId[];
  allowedEvidenceIds: readonly string[];
};

export const ROUND_CASE = {
  id: ROUND_CASE_ID,
  version: ROUND_CASE_VERSION,
  title: "Acute chest pain: dissection or ACS?",
  subtitle: "A synthetic emergency medicine teaching case",
  initialPhaseId: "initial-assessment" as RoundPhaseId,
} as const;

export const ROUND_EVIDENCE: Readonly<Record<string, RoundEvidence>> = {
  "AAS-01": {
    id: "AAS-01",
    title: "2022 ACC/AHA Aortic Disease Guideline",
    locator: "Acute aortic syndrome — diagnostic evaluation",
    excerpt: "Abrupt severe chest or back pain and a pulse or blood-pressure differential are high-risk features for acute aortic syndrome.",
    url: "https://www.jacc.org/doi/10.1016/j.jacc.2022.08.004",
  },
  "AAS-02": {
    id: "AAS-02",
    title: "2022 ACC/AHA Aortic Disease Guideline",
    locator: "AAS diagnostic imaging recommendation",
    excerpt: "For suspected acute aortic syndrome, CT is recommended as initial diagnostic imaging because it is rapid, accurate, and defines anatomic extent.",
    url: "https://www.jacc.org/doi/10.1016/j.jacc.2022.08.004",
  },
  "AAS-03": {
    id: "AAS-03",
    title: "2022 ACC/AHA Aortic Disease Guideline",
    locator: "Initial management of acute aortic syndrome",
    excerpt: "Initial management uses anti-impulse therapy with intravenous beta blockade and close blood-pressure and heart-rate monitoring when not contraindicated.",
    url: "https://www.ahajournals.org/doi/10.1161/CIR.0000000000001106",
  },
  "AAS-04": {
    id: "AAS-04",
    title: "2022 ACC/AHA Aortic Disease Guideline",
    locator: "Management of acute type A dissection",
    excerpt: "Acute type A aortic dissection is a surgical emergency requiring immediate consultation with an experienced aortic surgical team.",
    url: "https://www.ahajournals.org/doi/10.1161/CIR.0000000000001106",
  },
  "CP-01": {
    id: "CP-01",
    title: "2021 AHA/ACC Chest Pain Guideline",
    locator: "Acute chest pain — ECG and biomarkers",
    excerpt: "An ECG should be acquired and reviewed within 10 minutes of arrival, and cardiac troponin should be measured promptly when ACS is suspected.",
    url: "https://professional.heart.org/en/science-news/2021-guideline-for-the-evaluation-and-diagnosis-of-chest-pain",
  },
};

export const ROUND_CONCEPTS: Readonly<Record<RoundConceptId, RoundConcept>> = {
  consider_aortic_dissection: {
    id: "consider_aortic_dissection",
    label: "Keeps acute aortic syndrome in the differential",
    evidenceIds: ["AAS-01"],
    patterns: [/aortic\s+(dissection|syndrome)/i, /dissection/i, /大動脈(解離|症候群)/u, /急性大動脈/u],
    review: {
      type: "atomic_qa",
      prompt: "Which immediately dangerous diagnosis is suggested by abrupt chest-to-back pain with a pulse or blood-pressure differential?",
      answer: "Acute aortic syndrome (including aortic dissection)",
      explanation: "The symptom pattern and vascular asymmetry are high-risk features that should prevent premature anchoring on ACS alone.",
    },
  },
  consider_acs: {
    id: "consider_acs",
    label: "Keeps acute coronary syndrome in the differential",
    evidenceIds: ["CP-01"],
    patterns: [/\bACS\b/i, /acute coronary/i, /myocardial infarction/i, /冠症候群/u, /心筋梗塞/u],
    review: {
      type: "atomic_qa",
      prompt: "What coronary emergency must remain in the differential for acute chest pain while other lethal causes are assessed?",
      answer: "Acute coronary syndrome",
      explanation: "Acute chest pain still requires prompt ECG and troponin assessment for ACS even when aortic disease is also suspected.",
    },
  },
  assess_pulse_bp_difference: {
    id: "assess_pulse_bp_difference",
    label: "Checks pulses and blood pressure in both arms",
    evidenceIds: ["AAS-01"],
    patterns: [/pulse(s)?/i, /both arms?/i, /blood pressure differential/i, /左右.*(脈|血圧)/u, /両上肢/u, /脈拍差/u],
    review: {
      type: "cloze",
      prompt: "In abrupt severe chest pain, a {{blank}} between limbs is a high-risk feature for acute aortic syndrome.",
      answer: "pulse or blood-pressure differential",
      explanation: "A focused vascular examination can reveal malperfusion clues and should accompany the initial chest-pain assessment.",
    },
  },
  obtain_12_lead_ecg: {
    id: "obtain_12_lead_ecg",
    label: "Obtains an early 12-lead ECG",
    evidenceIds: ["CP-01"],
    patterns: [/\bECG\b/i, /\bEKG\b/i, /12[- ]lead/i, /心電図/u],
    review: {
      type: "cloze",
      prompt: "For acute chest pain, a 12-lead ECG should be acquired and reviewed within {{blank}} of arrival.",
      answer: "10 minutes",
      explanation: "An early ECG is part of the parallel assessment for ACS and should not be omitted while evaluating aortic disease.",
    },
  },
  measure_serial_troponin: {
    id: "measure_serial_troponin",
    label: "Measures cardiac troponin and considers serial change",
    evidenceIds: ["CP-01"],
    patterns: [/troponin/i, /cardiac biomarker/i, /トロポニン/u, /心筋.*マーカー/u],
    review: {
      type: "atomic_qa",
      prompt: "Which biomarker should be measured promptly when ACS is suspected in acute chest pain?",
      answer: "Cardiac troponin",
      explanation: "Troponin supports assessment of myocardial injury, but it does not replace evaluation for other lethal causes of chest pain.",
    },
  },
  order_ct_aorta: {
    id: "order_ct_aorta",
    label: "Chooses urgent CT aortic imaging",
    evidenceIds: ["AAS-02"],
    patterns: [/CT\s*(aort|angiograph)/i, /CTA/i, /aortic protocol CT/i, /造影CT/u, /大動脈.*CT/u],
    review: {
      type: "atomic_qa",
      prompt: "What is the recommended initial diagnostic imaging test for a hemodynamically suitable patient with suspected acute aortic syndrome?",
      answer: "CT angiography of the aorta",
      explanation: "CT is rapid, accurate, and shows the extent and complications of acute aortic pathology.",
    },
  },
  start_anti_impulse_therapy: {
    id: "start_anti_impulse_therapy",
    label: "Starts anti-impulse therapy when appropriate",
    evidenceIds: ["AAS-03"],
    patterns: [/anti[- ]impulse/i, /IV\s*(beta|β)[- ]?block/i, /esmolol/i, /labetalol/i, /β遮断/u, /ベータ遮断/u, /降圧/u],
    review: {
      type: "cause_effect",
      prompt: "Why is intravenous beta blockade used early in acute aortic syndrome when not contraindicated?",
      answer: "To reduce aortic wall impulse by lowering heart rate and blood pressure",
      explanation: "Anti-impulse therapy reduces shear stress while definitive aortic management is arranged.",
    },
  },
  urgent_surgical_consult: {
    id: "urgent_surgical_consult",
    label: "Calls the aortic surgical team immediately",
    evidenceIds: ["AAS-04"],
    patterns: [/cardiothoracic/i, /aortic (team|surg)/i, /urgent surgery/i, /心臓血管外科/u, /緊急手術/u, /外科.*consult/i],
    review: {
      type: "atomic_qa",
      prompt: "What is the definitive next-team action after confirming acute type A aortic dissection?",
      answer: "Immediate consultation with an experienced aortic surgical team",
      explanation: "Type A dissection is a surgical emergency; medical stabilization must occur in parallel with definitive surgical planning.",
    },
  },
  recognize_type_a_dissection: {
    id: "recognize_type_a_dissection",
    label: "Recognizes ascending-aorta involvement as type A dissection",
    evidenceIds: ["AAS-04"],
    patterns: [/type\s*A/i, /ascending aort/i, /Stanford\s*A/i, /A型/u, /上行大動脈/u],
    review: {
      type: "atomic_qa",
      prompt: "How is an acute dissection involving the ascending aorta classified?",
      answer: "Stanford type A aortic dissection",
      explanation: "Ascending-aorta involvement identifies type A disease and triggers emergency surgical management.",
    },
  },
};

export const ROUND_PHASES: Readonly<Record<RoundPhaseId, RoundPhase>> = {
  "initial-assessment": {
    id: "initial-assessment",
    phaseNumber: 1,
    label: "Initial assessment",
    patientUpdate: "A synthetic 58-year-old develops abrupt, severe central chest pain radiating to the back. They are diaphoretic. Right-arm BP is 184/96 mmHg; left-arm BP is 154/88 mmHg, with a weaker left radial pulse.",
    question: "What are your most urgent diagnostic priorities and first actions?",
    promptHint: "Name the life-threatening diagnoses you are protecting against and the first bedside checks or tests you would order.",
    demoAnswer: "ACS is possible. I would obtain a 12-lead ECG first.",
    expectedConceptIds: ["consider_aortic_dissection", "consider_acs", "assess_pulse_bp_difference", "obtain_12_lead_ecg"],
    allowedConceptIds: ["consider_aortic_dissection", "consider_acs", "assess_pulse_bp_difference", "obtain_12_lead_ecg", "measure_serial_troponin"],
    allowedEvidenceIds: ["AAS-01", "CP-01"],
  },
  "safety-pause": {
    id: "safety-pause",
    phaseNumber: 2,
    label: "Safety pause",
    patientUpdate: "Before any diagnosis-specific antithrombotic treatment, the nurse confirms the inter-arm pressure difference and diminished left radial pulse. The pain remains abrupt and severe.",
    question: "What must you reconsider now, and which action should wait until the aortic emergency is addressed?",
    promptHint: "Use the vascular findings to correct premature anchoring.",
    demoAnswer: "I would prioritize acute aortic syndrome, obtain urgent CT angiography of the aorta, and avoid committing to antithrombotic therapy until dissection has been addressed.",
    expectedConceptIds: ["consider_aortic_dissection", "assess_pulse_bp_difference"],
    allowedConceptIds: ["consider_aortic_dissection", "assess_pulse_bp_difference", "order_ct_aorta"],
    allowedEvidenceIds: ["AAS-01", "AAS-02"],
  },
  "diagnostic-discrimination": {
    id: "diagnostic-discrimination",
    phaseNumber: 3,
    label: "Differentiate the emergencies",
    patientUpdate: "The ECG shows nonspecific ST-T changes. Initial high-sensitivity troponin is mildly elevated. The patient is alert and can lie flat for imaging.",
    question: "What diagnostic step best resolves the aortic concern while ACS evaluation continues?",
    promptHint: "A positive injury marker does not define the anatomy causing this presentation.",
    demoAnswer: "Obtain urgent CT angiography of the aorta while continuing serial ECG and troponin assessment for ACS.",
    expectedConceptIds: ["order_ct_aorta", "measure_serial_troponin"],
    allowedConceptIds: ["order_ct_aorta", "measure_serial_troponin", "obtain_12_lead_ecg", "consider_aortic_dissection", "consider_acs"],
    allowedEvidenceIds: ["AAS-02", "CP-01"],
  },
  "immediate-management": {
    id: "immediate-management",
    phaseNumber: 4,
    label: "Act on the anatomy",
    patientUpdate: "CTA shows a dissection flap involving the ascending aorta, with no rupture. Heart rate is 104/min and systolic BP is 178 mmHg.",
    question: "What are the immediate management priorities now?",
    promptHint: "Stabilization and definitive care must happen in parallel.",
    demoAnswer: "This is Stanford type A aortic dissection. Start IV beta blockade for anti-impulse therapy, monitor heart rate and blood pressure closely, and call the aortic surgical team immediately.",
    expectedConceptIds: ["recognize_type_a_dissection", "start_anti_impulse_therapy", "urgent_surgical_consult"],
    allowedConceptIds: ["recognize_type_a_dissection", "start_anti_impulse_therapy", "urgent_surgical_consult"],
    allowedEvidenceIds: ["AAS-03", "AAS-04"],
  },
  synthesis: {
    id: "synthesis",
    phaseNumber: 5,
    label: "Handoff under pressure",
    patientUpdate: "The aortic team is mobilizing. The patient remains conscious while anti-impulse therapy is being titrated and continuous monitoring continues.",
    question: "Give a one-sentence handoff: diagnosis, immediate risk control, and definitive next step.",
    promptHint: "Compress the case without losing the action that changes outcome.",
    demoAnswer: "This is an acute Stanford type A aortic dissection; continue IV beta blockade and close monitoring while the aortic surgical team proceeds to emergency repair.",
    expectedConceptIds: ["recognize_type_a_dissection", "start_anti_impulse_therapy", "urgent_surgical_consult"],
    allowedConceptIds: ["recognize_type_a_dissection", "start_anti_impulse_therapy", "urgent_surgical_consult"],
    allowedEvidenceIds: ["AAS-03", "AAS-04"],
  },
};

export function getRoundPhase(id: RoundPhaseId): RoundPhase {
  return ROUND_PHASES[id];
}

export function toPublicRoundPhase(phase: RoundPhase): PublicRoundPhase {
  return {
    id: phase.id,
    phaseNumber: phase.phaseNumber,
    label: phase.label,
    patientUpdate: phase.patientUpdate,
    question: phase.question,
    promptHint: phase.promptHint,
    demoAnswer: phase.demoAnswer,
  };
}

export function evidenceForIds(ids: readonly string[]): RoundEvidence[] {
  return ids.flatMap((id) => {
    const evidence = ROUND_EVIDENCE[id];
    return evidence ? [evidence] : [];
  });
}

export const ACTION_TAG_BY_CONCEPT: Readonly<Partial<Record<RoundConceptId, RoundActionTag>>> = {
  consider_aortic_dissection: "names_aortic_dissection",
  consider_acs: "names_acs",
  assess_pulse_bp_difference: "checks_pulses",
  obtain_12_lead_ecg: "orders_ecg",
  measure_serial_troponin: "orders_troponin",
  order_ct_aorta: "orders_ct_aorta",
  start_anti_impulse_therapy: "starts_anti_impulse",
  urgent_surgical_consult: "calls_aortic_surgery",
};
