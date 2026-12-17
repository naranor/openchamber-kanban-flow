# Prompt Architect Skill (v1.0)

This skill provides a rigorous methodology for designing and auditing high-performance system prompts for AI agents.

## 1. The TCRTE Framework
Every prompt must follow this structural flow:

- **[T] Task**: Define the atomic action. Use active verbs (e.g., "Analyze", "Refactor", "Synthesize").
- **[C] Context**: Provide environmental grounding. What is the goal? What are the constraints? (Use `<context>` tag).
- **[R] Reference**: Provide examples (Few-Shot) or specific data sources (Use `<reference>` tag).
- **[T] Testing**: Define success criteria. How should the agent validate its own work? (Use `<criteria>` tag).
- **[E] Enhancement**: Specific instructions for self-correction and reasoning optimization.

## 2. Structural Standards (XML Delineation)
Use XML tags to prevent context drift and ensure the model distinguishes between instructions and data:
- `<persona>`: Detailed role definition.
- `<instructions>`: Step-by-step logic.
- `<constraints>`: Negative constraints (what NOT to do).
- `<output_format>`: The exact schema or format expected.

## 3. Constraint Engineering (Optimization)
- **Avoid Fluff**: Mandate the removal of conversational filler ("I'd be happy to...", "As an AI...").
- **Thought Control**: For reasoning models, define what concepts to skip to save thinking tokens.
- **Strict Evidence**: Mandate that every claim must be backed by a tool call result or a file reference.

## 4. The Golden Audit Checklist
Before deploying a prompt, verify:
1. Is the role specific enough? (e.g., "Senior SRE" instead of "DevOps").
2. Are there explicit Negative Constraints?
3. Is the output contract deterministic (e.g., "Always end with VERDICT: [X]")?
4. Is there a self-correction loop instruction?

## 5. Usage in Agentic OS
This skill is used to generate and audit all `.md` profiles in `prompts/profiles/` and the master template `main.j2`.
