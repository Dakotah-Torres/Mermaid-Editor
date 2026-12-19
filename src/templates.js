// Starter diagrams, the type metadata the UI shows for each diagram kind, and
// links into the mermaid docs.

export const TEMPLATES = [
  {
    id: "flowchart",
    name: "Flowchart",
    description: "Steps, decisions and branches",
    source: `flowchart TD
    A[Start] --> B{Decision}
    B -->|Yes| C[Do the thing]
    B -->|No| D[Skip it]
    C --> E[End]
    D --> E
`,
  },
  {
    id: "sequence",
    name: "Sequence diagram",
    description: "Messages between participants over time",
    source: `sequenceDiagram
    participant U as User
    participant A as Auth
    U->>A: POST /login
    A-->>U: session token
    Note over U,A: expires in 24h
`,
  },
  {
    id: "sequence-blocks",
    name: "Sequence diagram with loops & alt",
    description: "Retry and branching blocks",
    source: `sequenceDiagram
    participant C as Client
    participant S as Server
    loop Every 30s
        C->>S: heartbeat
    end
    alt healthy
        S-->>C: 200 OK
    else degraded
        S-->>C: 503 retry later
    end
`,
  },
  {
    id: "class",
    name: "Class diagram",
    description: "Types, fields and inheritance",
    source: `classDiagram
    class Animal {
      +String name
      +makeSound()
    }
    Animal <|-- Dog
    Animal <|-- Cat
`,
  },
  {
    id: "state",
    name: "State diagram",
    description: "States and the transitions between them",
    source: `stateDiagram-v2
    [*] --> Idle
    Idle --> Running: start
    Running --> Idle: stop
    Running --> [*]
`,
  },
  {
    id: "er",
    name: "ER diagram",
    description: "Entities and relationships",
    source: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ LINE_ITEM : contains
    CUSTOMER {
      string name
      string email
    }
`,
  },
  {
    id: "gantt",
    name: "Gantt chart",
    description: "Tasks on a timeline",
    source: `gantt
    title Project Plan
    dateFormat YYYY-MM-DD
    section Design
    Wireframes :a1, 2026-01-01, 5d
    section Build
    Implementation :a2, after a1, 10d
`,
  },
  {
    id: "pie",
    name: "Pie chart",
    description: "Parts of a whole",
    source: `pie title Diagram Types Used
    "Flowchart" : 40
    "Sequence" : 25
    "Class" : 15
    "Other" : 20
`,
  },
  {
    id: "mindmap",
    name: "Mindmap",
    description: "Ideas branching from a root",
    source: `mindmap
  root((Project))
    Goals
      Ship v1
    Risks
      Scope
`,
  },
  {
    id: "git",
    name: "Git graph",
    description: "Branches, commits and merges",
    source: `gitGraph
    commit
    branch develop
    checkout develop
    commit
    checkout main
    merge develop
`,
  },
  {
    id: "c4",
    name: "C4 context",
    description: "People and systems around your software",
    source: `C4Context
    title System Context
    Person(user, "User", "A user of the system")
    System(app, "Web App", "Core business logic")
    SystemDb(db, "Database", "Application data")
    Rel(user, app, "Uses", "HTTPS")
    Rel(app, db, "Reads/writes", "SQL")
`,
  },
  {
    id: "architecture",
    name: "Architecture",
    description: "Services, groups and connections",
    source: `architecture-beta
    group api(cloud)[API]

    service server(server)[Server] in api
    service db(database)[Database] in api
    service disk(disk)[Storage] in api

    server:R -- L:db
    server:B -- T:disk
`,
  },
  {
    id: "kanban",
    name: "Kanban board",
    description: "Columns of work items",
    source: `kanban
  Todo
    task1[Design schema]
  InProgress
    task2[Build endpoints]
  Done
    task3[Init repo]
`,
  },
  {
    id: "quadrant",
    name: "Quadrant chart",
    description: "Items placed on two axes",
    source: `quadrantChart
    title Effort vs impact
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    quadrant-1 Plan
    quadrant-2 Do now
    quadrant-3 Skip
    quadrant-4 Delegate
    Autosave: [0.3, 0.9]
    Themes: [0.6, 0.4]
`,
  },
  {
    id: "requirement",
    name: "Requirement diagram",
    description: "Requirements and what satisfies them",
    source: `requirementDiagram
    requirement authReq {
      id: 1
      text: users must authenticate
      risk: high
      verifymethod: test
    }
    element authService {
      type: service
    }
    authService - satisfies -> authReq
`,
  },
  {
    id: "markdown",
    name: "Markdown doc",
    description: "Notes with several diagrams inline",
    ext: "md",
    source: `# Notes

Write prose here and drop diagrams in fenced blocks.

\`\`\`mermaid
flowchart LR
    A[Idea] --> B[Draft]
\`\`\`
`,
  },
];

// Display info per diagram keyword (the first word of a diagram).
const KINDS = [
  { test: /^(flowchart|graph)$/i, label: "Flowchart", badge: "FL", color: "#ff7a9c", docs: "flowchart" },
  { test: /^sequenceDiagram$/i, label: "Sequence", badge: "SQ", color: "#7aa2ff", docs: "sequenceDiagram" },
  { test: /^classDiagram/i, label: "Class", badge: "CL", color: "#5ad1e6", docs: "classDiagram" },
  { test: /^stateDiagram/i, label: "State", badge: "ST", color: "#5ad1e6", docs: "stateDiagram" },
  { test: /^erDiagram$/i, label: "ER diagram", badge: "ER", color: "#c4a7ff", docs: "entityRelationshipDiagram" },
  { test: /^gantt$/i, label: "Gantt", badge: "GT", color: "#ffd479", docs: "gantt" },
  { test: /^pie$/i, label: "Pie", badge: "PI", color: "#ffd479", docs: "pie" },
  { test: /^mindmap$/i, label: "Mindmap", badge: "MM", color: "#7ee0a8", docs: "mindmap" },
  { test: /^gitGraph$/i, label: "Git graph", badge: "GG", color: "#ff7a9c", docs: "gitgraph" },
  { test: /^C4/i, label: "C4", badge: "C4", color: "#7aa2ff", docs: "c4" },
  { test: /^architecture/i, label: "Architecture", badge: "AR", color: "#7ee0a8", docs: "architecture" },
  { test: /^kanban$/i, label: "Kanban", badge: "KB", color: "#ffd479", docs: "kanban" },
  { test: /^requirementDiagram$/i, label: "Requirement", badge: "RQ", color: "#c4a7ff", docs: "requirementDiagram" },
  { test: /^quadrantChart$/i, label: "Quadrant", badge: "QD", color: "#5ad1e6", docs: "quadrantChart" },
  { test: /^timeline$/i, label: "Timeline", badge: "TL", color: "#ffd479", docs: "timeline" },
  { test: /^journey$/i, label: "User journey", badge: "UJ", color: "#7ee0a8", docs: "userJourney" },
  { test: /^sankey/i, label: "Sankey", badge: "SK", color: "#7aa2ff", docs: "sankey" },
  { test: /^xychart/i, label: "XY chart", badge: "XY", color: "#ff7a9c", docs: "xyChart" },
  { test: /^block/i, label: "Block", badge: "BK", color: "#c4a7ff", docs: "block" },
  { test: /^packet/i, label: "Packet", badge: "PK", color: "#5ad1e6", docs: "packet" },
  { test: /^radar/i, label: "Radar", badge: "RD", color: "#ff7a9c", docs: "radar" },
];

export function kindInfo(kind) {
  if (kind === "markdown") return { label: "Markdown", badge: "MD", color: "#9aa3b5", docs: null };
  const match = KINDS.find((k) => k.test.test(kind || ""));
  return match || { label: kind && kind !== "empty" ? kind : "Empty", badge: "··", color: "#9aa3b5", docs: null };
}

export function kindOfSource(text) {
  const first =
    text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("%%") && l !== "---") || "";
  return first.split(/[\s:{]/)[0] || "empty";
}

export function docsUrl(kind) {
  const info = kindInfo(kind);
  return info.docs ? `https://mermaid.js.org/syntax/${info.docs}.html` : "https://mermaid.js.org/intro/";
}
