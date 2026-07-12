# Competitive landscape

## Executive conclusion

Memory Forge should not position itself as "the Japanese version of Turbo AI." That category is already crowded. It should position itself as:

> A source-grounded memory coach for Japanese medical students that converts PDF content into exam-shaped recall tasks and prescribes exactly what to study today.

The nearest direct Japanese competitor is Memly, not Turbo AI. Memly already offers PDF/image/audio/YouTube import, AI card and question generation, FSRS-based review, explanations, mnemonic suggestions, web/mobile apps, and low-cost plans. Therefore "Japanese + PDF + AI cards + spaced repetition" is not a defensible position by itself.

## Competitive comparison

| Product | Why users choose it | Inputs / outputs | Memory system | Trust / source grounding | Main advantage | Opening for Memory Forge |
|---|---|---|---|---|---|---|
| Turbo AI | Fast all-in-one conversion of lectures and files into polished study materials | PDF, video, audio, documents → editable notes, flashcards, quizzes, podcasts | Smart spaced repetition | Source-level grounding is not the core visible promise | Breadth, polish, mobile, large user base | Beat it on Japanese medical specificity, per-question evidence, and daily prescription |
| StudyFetch | AI tutor that knows the user's course materials | Notes, slides, lectures, PDFs → flashcards, quizzes, tests, study plans, tutor | Spaced repetition and personalized planning | Tutor is grounded in uploaded materials, but per-card page evidence is not its central positioning | Strong tutor and broad study workflow | Avoid tutor-first competition; win on trustworthy recall and exam workflow |
| RemNote | Long-term note-taking and memory in one system | Notes, PDFs, YouTube → cards, quizzes, summaries, AI grading/chat | Mature FSRS and exam scheduler | Annotated PDFs and document-aware AI | Best-in-class knowledge base + SRS integration | Do not compete as a note app; offer faster time-to-study and simpler Japanese exam workflow |
| Gizmo | Makes study engaging and social | Text/PDF/PPT → AI flashcards, tutor, live quiz | Spaced repetition and active recall | Limited visible page-level evidence model | Gamification, social loops, simple habit formation | Win on high-stakes trust and professional/medical learning quality |
| Knowt | Free alternative to Quizlet with many modes | Notes, PDFs, PPTs, videos → flashcards, guides, tests | Spaced repetition, Learn mode | Not primarily positioned around evidence traceability | Free modes, mobile, exam hubs, large content library | Localize deeply to Japanese exams rather than build a content marketplace early |
| Quizlet | Familiarity, huge content network, multiple study modes | Notes/slides/videos → flashcards, guides, tests | Adaptive Learn and practice | Not primarily a source-audit product | Distribution, network effects, user-generated content | Do not fight its library; focus on private materials and verified recall |
| NotebookLM | Trustworthy understanding of uploaded sources | PDF/web/Drive/YouTube/audio → grounded chat, summaries, audio/video | No core FSRS memory workflow | Excellent citations and navigation to source context | Source-grounded understanding | Combine NotebookLM-like trust with real spaced retrieval and exam planning |
| Anki | Maximum control and proven long-term repetition | Mostly manual/imported cards and media | Mature FSRS/SM-2, extensive customization | Depends on card creator | Power, ecosystem, offline, reliability | Remove authoring burden while preserving editability and trust |
| Memly | Japanese AI memory coach | PDF, image, text, audio, YouTube → cards/questions, explanations, mnemonics | FSRS 6.0 | General source import, but page-level evidence is not the dominant message | Direct Japanese competitor, low pricing, mobile/web | Must outperform on source evidence, knowledge-type routing, medical exam profile, and planning |
| KardsAI | Easy AI flashcard creation across devices | PDF/text/prompt/images → flashcards, quizzes, guides | Spaced repetition | Not positioned around detailed evidence audit | Simple cross-platform creation, offline, sharing | Win with domain quality and a measurable retention outcome |
| Japanese image-to-card apps | Quick conversion of photos and notes into questions | Images → Q&A/multiple choice | Basic forgetting-curve review | Usually limited | Simple mobile capture | Later add image/OCR only after text-PDF retention is validated |

## Feature implications

### Table stakes

- PDF upload
- AI card generation
- Atomic Q&A and cloze
- spaced repetition / FSRS
- mobile-responsive review
- basic explanations
- editing and deleting generated cards
- simple analytics

### Defensible wedge

Memory Forge should compound five capabilities:

1. **Evidence traceability**: every question exposes its source document, page, excerpt, chunk, and grounding flags; users can open the exact source context; weak evidence is visible before study.
2. **Knowledge-type-aware generation**: definition → atomic Q&A; numeric threshold → cloze or exact answer; mechanism → cause/effect; similar conditions → compare/contrast; ordered management → sequence recall; clinical application → case-based question.
3. **Japanese medical exam profiles**: CBT, in-school examination, Japanese National Medical Examination, and USMLE bridge; use configurable profiles rather than irreversible medical-only architecture.
4. **Daily learning prescription**: due reviews + exam date + available minutes + importance + weak areas; answer what to study now, how long it will take, and why.
5. **Quality feedback flywheel**: capture approved, edited, rejected, ambiguous, too detailed, wrong, weak evidence, duplicate, and high-yield feedback; never use user content for model improvement without explicit consent.

## Key strategic warning

Do not launch until users can immediately see at least one of these differences:

- "This answer is supported by page 14, and I can inspect the excerpt."
- "This mechanism became a causal-recall problem, not a random blank."
- "I have 12 minutes today; the app created a realistic plan for my upcoming exam."
- "The app recognized this as initial management, differential, or a numeric threshold."

Research sources are listed in [SOURCES.md](SOURCES.md). Product claims here are strategic hypotheses, not implementation claims.
