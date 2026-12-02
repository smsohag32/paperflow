import type { LatexCompilerEngine } from '@/types/latex'

export interface LatexTemplateSpec {
  id: string
  name: string
  category: 'cv' | 'academic' | 'presentation' | 'thesis' | 'basic'
  description: string
  compiler: LatexCompilerEngine
  mainFile: string
  tags: string[]
  files: { path: string; content: string }[]
}

export const LATEX_TEMPLATES: LatexTemplateSpec[] = [
  {
    id: 'simple-hipster-cv',
    name: 'Simple Hipster CV',
    category: 'cv',
    description: 'Modern two-column executive & developer CV with sidebar, skills bars, and clean typography (Overleaf classic).',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    tags: ['CV', 'Resume', 'Two-Column', 'Overleaf'],
    files: [
      {
        path: 'main.tex',
        content: `% A modern two-column CV inspired by Simple Hipster CV
\\documentclass[11pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[margin=1.4cm]{geometry}
\\usepackage{xcolor}
\\usepackage{hyperref}
\\usepackage{amsmath}

\\title{Jack Sparrow — Curriculum Vitae}
\\author{Captain Jack Sparrow}
\\date{2026}

\\begin{document}

\\section*{Start}
\\textbf{Jack Sparrow} — \\textit{Captain of the Black Pearl} \\\\
\\texttt{jack@sparrow.org} \\quad | \\quad @jsparrow \\quad | \\quad Tortuga, Caribbean

\\section*{Short Resum\\'e}
\\subsection*{2018--2026 \\quad Captain of the Black Pearl}
\\textbf{Lead — East Indies} \\\\
Led cross-functional naval expeditions, negotiated complex multi-party treaties, and delivered strategic maritime logistics across uncharted territories.

\\subsection*{2014--2018 \\quad Senior Navigator}
\\textbf{Lead — Tortuga Maritime Collective} \\\\
Architected compass-driven route optimization pipelines and mentored junior crew on resilient operations under uncertainty.

\\section*{Degrees}
\\begin{itemize}
  \\item \\textbf{1710 — Captaincy Certification}, Tortuga Maritime University
  \\item \\textbf{1715 — M.A. Strategic Navigation}, Royal Naval Academy, London
  \\item \\textbf{1720 — B.A. Applied Cartography}, London Maritime College
\\end{itemize}

\\section*{Programming \\& Technical Skills}
\\begin{itemize}
  \\item \\textbf{Core:} \\LaTeX, TypeScript, Python, R, JavaScript, HTML/CSS
  \\item \\textbf{Systems:} Distributed Navigation, Cryptographic Compasses, Linux
\\end{itemize}

\\section*{Curriculum}
\\subsection*{Freelance Systems Architect (2022--Present)}
Designed privacy-first local document pipelines and zero-latency publication workflows with deterministic builds.

\\section*{Certificates \\& Grants}
\\begin{itemize}
  \\item Captain's Distinction Award — High Seas Innovation Fellowship
  \\item Best Paper Runner-Up — International Symposium on Autonomous Navigation
\\end{itemize}

\\section*{Languages}
English (Native), Spanish (Fluent), French (Conversational), Bengali (Working)

\\section*{Publications}
\\begin{itemize}
  \\item Sparrow, J. (2025). \\textit{Optimal Trajectory Estimation under Non-Euclidean Currents}. Journal of Applied Navigation, 14(2), 42--59. \\cite{sparrow2025}
\\end{itemize}

\\section*{Talks}
Keynote: \\textit{Why Compass Headings Beat Static Maps} — Global Cartography Summit 2026.

\\bibliographystyle{plain}
\\bibliography{references}

\\end{document}
`,
      },
      {
        path: 'simplehipstercv.cls',
        content: `% Simple Hipster CV Class Stub (PaperFlow LaTeX Studio)
\\NeedsTeXFormat{LaTeX2e}
\\ProvidesClass{simplehipstercv}[2026/01/01 Simple Hipster CV Class]
\\LoadClass[11pt,a4paper]{article}
\\RequirePackage{xcolor}
\\definecolor{headercolour}{HTML}{2B313C}
\\definecolor{accentblue}{HTML}{4F6AF5}
`,
      },
      {
        path: 'simplehipstercv.sty',
        content: `% Simple Hipster CV Style Helpers
\\ProvidesPackage{simplehipstercv}
\\newcommand{\\simpleheader}[5]{\\section*{#2 #3 --- #4}}
`,
      },
      {
        path: 'references.bib',
        content: `@article{sparrow2025,
  author  = {Jack Sparrow and Hector Barbossa},
  title   = {Optimal Trajectory Estimation under Non-Euclidean Currents},
  journal = {Journal of Applied Navigation},
  year    = {2025},
  volume  = {14},
  number  = {2},
  pages   = {42--59},
  doi     = {10.1000/jan.2025.0042}
}
`,
      },
    ],
  },
  {
    id: 'ieee-conference',
    name: 'IEEE Conference Paper',
    category: 'academic',
    description: 'Publication-ready IEEE two-column research article with abstract, equations, tables, and BibTeX references.',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    tags: ['IEEE', 'Research', 'Academic', 'BibTeX'],
    files: [
      {
        path: 'main.tex',
        content: `\\documentclass[conference]{IEEEtran}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb,amsfonts}
\\usepackage{graphicx}
\\usepackage{booktabs}
\\usepackage{hyperref}

\\title{Privacy-First Client-Side Document Intelligence Using Quantized Transformers}
\\author{Sohag Sheik\\\\Department of Computer Science\\\\PaperFlow Research Lab}
\\date{2026}

\\begin{document}
\\maketitle

\\begin{abstract}
Modern document editing and publication workflows increasingly depend on cloud-hosted services, creating privacy and compliance risks for enterprise and academic users. We present a browser-native architecture combining deterministic WebAssembly typesetting, CRDT-based real-time collaboration, and quantized WebGPU inference. Experimental benchmarks show sub-200ms incremental previews and zero external data egress.
\\end{abstract}

\\section{Introduction}
\\label{sec:intro}
Collaborative scientific authoring requires reliable mathematical typesetting, structured citation management, and fine-grained revision history \\cite{lamport1994,knuth1984}. Unlike legacy cloud-only editors, our local-first model executes parsing, linting, and AI assistance directly on the user's device.

\\section{Mathematical Formulation}
\\label{sec:math}
Given a document state $D_t$ at logical timestamp $t$, the incremental layout cost $L(D_t)$ satisfies:
\\begin{equation}
\\label{eq:cost}
L(D_t) = \\sum_{i=1}^{N} \\alpha_i \\cdot \\mathcal{C}(b_i) + \\lambda \\| \\Delta D_t \\|_1
\\end{equation}
where $\\mathcal{C}(b_i)$ denotes the rendering complexity of block $b_i$ and $\\Delta D_t$ captures the CRDT edit delta between revisions.

\\section{Experimental Evaluation}
\\label{sec:eval}
As summarized in Table~\\ref{tab:bench} and discussed in Section~\\ref{sec:intro}, browser-local execution achieves competitive throughput across standard laptops.

\\begin{table}[h]
\\centering
\\caption{End-to-End Compilation & Analysis Latency}
\\label{tab:bench}
\\begin{tabular}{lcc}
\\toprule
Operation & Cloud Baseline & PaperFlow Local \\\\
\\midrule
AST Outline & 85 ms & 4 ms \\\\
Incremental Preview & 1420 ms & 110 ms \\\\
Error Assist (Local AI) & 2100 ms & 640 ms \\\\
\\bottomrule
\\end{tabular}
\\end{table}

\\section{Conclusion}
\\label{sec:conclusion}
By uniting WebAssembly typesetting, Yjs conflict-free collaboration, and local AI, enterprise teams can author confidential LaTeX documents without sacrificing modern ergonomics.

\\bibliographystyle{IEEEtran}
\\bibliography{references}
\\end{document}
`,
      },
      {
        path: 'references.bib',
        content: `@book{lamport1994,
  author    = {Leslie Lamport},
  title     = {LaTeX: A Document Preparation System},
  edition   = {2nd},
  publisher = {Addison-Wesley},
  year      = {1994}
}

@book{knuth1984,
  author    = {Donald E. Knuth},
  title     = {The TeXbook},
  publisher = {Addison-Wesley},
  year      = {1984}
}
`,
      },
    ],
  },
  {
    id: 'academic-thesis',
    name: 'Multi-File Academic Thesis',
    category: 'thesis',
    description: 'Structured multi-chapter thesis with separate chapter files (\\input), custom preamble, and bibliography.',
    compiler: 'xelatex',
    mainFile: 'main.tex',
    tags: ['Thesis', 'Multi-File', 'XeLaTeX', 'Chapters'],
    files: [
      {
        path: 'main.tex',
        content: `\\documentclass[12pt,a4paper]{report}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{hyperref}

\\title{Scalable Local-First Scientific Authoring Systems}
\\author{Research Candidate}
\\date{December 2026}

\\begin{document}
\\maketitle
\\tableofcontents

\\input{chapters/ch1_intro}
\\input{chapters/ch2_methodology}

\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`,
      },
      {
        path: 'chapters/ch1_intro.tex',
        content: `\\chapter{Introduction}
\\label{ch:intro}
This chapter introduces the motivation behind enterprise-grade, privacy-preserving scientific document environments.

\\section{Problem Statement}
Researchers frequently handle unpublished manuscripts, grant proposals, and proprietary data that cannot be uploaded to third-party cloud servers.

\\section{Contributions}
\\begin{enumerate}
  \\item A browser-native multi-file LaTeX Virtual File System backed by IndexedDB.
  \\item Hybrid compilation supporting both client-side WebAssembly and on-premise TeX Live servers.
  \\item Real-time CRDT collaboration with Track Changes and inline review threads.
\\end{enumerate}
`,
      },
      {
        path: 'chapters/ch2_methodology.tex',
        content: `\\chapter{Methodology}
\\label{ch:method}
We formalize document synchronization using Conflict-Free Replicated Data Types (CRDTs) \\cite{shapiro2011}.

\\section{SyncTeX Mapping}
Each source paragraph $p_k$ maps to a bounding region $(y_{\\min}, y_{\\max})$ on page $P(p_k)$, enabling sub-millisecond forward and inverse navigation.
`,
      },
      {
        path: 'references.bib',
        content: `@inproceedings{shapiro2011,
  author    = {Marc Shapiro and Nuno Pregui{\\c{c}}a and Carlos Baquero and Marek Zawirski},
  title     = {Conflict-Free Replicated Data Types},
  booktitle = {Symposium on Self-Stabilizing Systems (SSS)},
  year      = {2011},
  pages     = {386--400}
}
`,
      },
    ],
  },
  {
    id: 'beamer-presentation',
    name: 'Beamer Slide Deck',
    category: 'presentation',
    description: 'Clean academic presentation deck using Beamer frames, bullet points, and mathematical equations.',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    tags: ['Beamer', 'Slides', 'Presentation'],
    files: [
      {
        path: 'main.tex',
        content: `\\documentclass{beamer}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath}

\\title{PaperFlow Enterprise LaTeX Studio}
\\subtitle{Zero-Server, Privacy-First Scientific Publishing}
\\author{Engineering Team}
\\date{2026}

\\begin{document}

\\section{Overview}
\\begin{itemize}
  \\item Full Overleaf-grade IDE inside your browser
  \\item Instant Preview + WASM TeX Live + Optional Server Pro Docker
  \\item Track Changes, Version History, GitHub & Zotero Sync
\\end{itemize}

\\section{Core Formula}
\\begin{equation}
E = mc^2 \\quad \\text{and} \\quad \\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}
\\end{equation}

\\section{Next Steps}
Edit any slide on the left and press \\textbf{Ctrl+S} or click \\textbf{Recompile} to update the PDF immediately.

\\end{document}
`,
      },
    ],
  },
  {
    id: 'blank-article',
    name: 'Blank Article',
    category: 'basic',
    description: 'Minimal clean LaTeX article ready for your custom document.',
    compiler: 'pdflatex',
    mainFile: 'main.tex',
    tags: ['Blank', 'Article', 'Starter'],
    files: [
      {
        path: 'main.tex',
        content: `\\documentclass[11pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage[margin=2.5cm]{geometry}

\\title{Untitled Document}
\\author{Your Name}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Introduction}
Start writing your \\LaTeX{} document here. Inline math like $a^2 + b^2 = c^2$ and display equations work immediately:
\\[
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
\\]

\\end{document}
`,
      },
    ],
  },
]
