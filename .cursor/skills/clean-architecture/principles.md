# Clean Architecture: The Principles

Complete catalogue of the principles Uncle Bob states in "The Clean Architecture" (blog, 13 August 2012) and in *Clean Architecture: A Craftsman's Guide to Software Structure and Design* (2017). Chapter numbers refer to the book.

## Contents

1. Origins
2. Purpose of architecture
3. Programming paradigms
4. Design principles (SOLID)
5. Component principles
6. Policy, level and business rules
7. The Clean Architecture
8. Boundaries
9. Humble Objects
10. Main
11. Services
12. Tests
13. Details: database, web, frameworks, hardware
14. Screaming Architecture
15. Organising the code
16. Sources

## 1. Origins

The 2012 article integrates several architectures into one idea:

- Hexagonal Architecture, also called Ports and Adapters
- Onion Architecture
- Screaming Architecture (Uncle Bob, 2011)
- DCI
- BCE, Boundary-Control-Entity

All share one objective, separation of concerns, and one means, layers: at least one layer for business rules and another for interfaces. Each yields a system that is:

1. **Independent of frameworks.** Frameworks are tools, not constraints the system is crammed into.
2. **Testable.** Business rules are tested without UI, database, web server or any external element.
3. **Independent of the UI.** A web UI can be replaced by a console UI without touching business rules.
4. **Independent of the database.** Business rules are not bound to Oracle, SQL Server, Mongo or anything else.
5. **Independent of any external agency.** Business rules know nothing about the outside world.

## 2. Purpose of Architecture (ch. 1, 2, 15)

- There is no difference between design and architecture. Low-level details and high-level structure form one continuous fabric.
- **Goal:** minimise the human resources required to build and maintain the system. The measure of design quality is the effort needed to meet the customer's needs, and whether that effort stays low over the system's life.
- **Two values.** Software delivers behaviour (urgent) and structure (important). A program that works but cannot be changed becomes useless when requirements change. A program that does not work but is easy to change can be made to work. Structure is therefore the more important value, and defending it is the developer's responsibility.
- **Architecture is the shape** given to a system: its division into components, their arrangement, and how they communicate. The shape exists to ease development, deployment, operation and maintenance.
- **Keep options open.** Every system decomposes into policy and details. A good architect maximises the number of decisions not made: database, web server, framework, protocol and dependency injection choices are deferred and made irrelevant to policy.
- **Device independence.** Policy should not know which device, format or mechanism it talks to.

## 3. Programming Paradigms (ch. 3-6)

Each paradigm removes a capability and thereby imposes discipline.

| Paradigm | Disciplines | Architectural use |
|---|---|---|
| Structured | Direct transfer of control | Decompose into small provable, falsifiable (testable) functions |
| Object-oriented | Indirect transfer of control | Polymorphism gives absolute control over the direction of every source code dependency. This is what makes plugin architectures and dependency inversion possible |
| Functional | Assignment | Immutability removes race conditions, deadlocks and concurrent-update problems. Segregate mutable components from immutable ones and push as much processing as possible into the immutable ones. Event sourcing stores transactions rather than state |

## 4. Design Principles: SOLID (ch. 7-11)

SOLID arranges functions and data into modules that tolerate change, are easy to understand and are reusable.

- **SRP, Single Responsibility.** A module should be responsible to one, and only one, actor. It does not mean "do one thing". Code that different actors change must be separated, otherwise one actor's change breaks another's behaviour (accidental duplication, merge conflicts).
- **OCP, Open-Closed.** An artifact is open for extension and closed for modification. Achieved by separating what changes for different reasons (SRP) and directing dependencies (DIP) so that higher-level components are protected from changes in lower-level ones. If A must be protected from B, B depends on A.
- **LSP, Liskov Substitution.** Implementations of an interface must be substitutable. A violation forces special cases into the architecture, including across service and REST interfaces.
- **ISP, Interface Segregation.** Do not depend on things you do not use. Depending on a module that carries unneeded baggage causes unexpected recompilation, redeployment and failure.
- **DIP, Dependency Inversion.** Source code dependencies refer to abstractions, not to volatile concretions:
  - do not refer to volatile concrete classes;
  - do not derive from volatile concrete classes;
  - do not override concrete functions;
  - never mention the name of anything concrete and volatile.
  
  Stable concretions (the language's standard types) are exempt. Object creation uses abstract factories. DIP violations cannot be removed entirely; they are gathered into a small number of concrete components, typically Main.

## 5. Component Principles (ch. 12-14)

Components are the units of deployment: jars, DLLs, gems, packages. Good components stay independently deployable and developable however they are finally linked.

**Cohesion: what goes into a component**

- **REP, Reuse/Release Equivalence.** The granule of reuse is the granule of release. Classes grouped into a component are releasable together under one version.
- **CCP, Common Closure.** Gather classes that change at the same time for the same reasons; separate those that change at different times or for different reasons. SRP for components.
- **CRP, Common Reuse.** Do not force users of a component to depend on things they do not need. ISP for components.

The three pull against each other: REP and CCP enlarge components, CRP shrinks them. The balance shifts with the project's maturity, from developability early on toward reusability later.

**Coupling: relations between components**

- **ADP, Acyclic Dependencies.** No cycles in the component dependency graph. Break a cycle by inverting a dependency (DIP) or by extracting a new component both sides depend on. The component structure is not designed top-down; it evolves with the system as a map of buildability and maintainability.
- **SDP, Stable Dependencies.** Depend in the direction of stability. Instability \(I = \frac{\text{fan-out}}{\text{fan-in} + \text{fan-out}}\); \(I\) must decrease along each dependency. A component meant to be easy to change must not be depended on by one that is hard to change.
- **SAP, Stable Abstractions.** A component should be as abstract as it is stable. Abstractness \(A = \frac{N_a}{N_c}\). Distance from the main sequence \(D = |A + I - 1|\) should be near zero. Stable and concrete is the zone of pain; abstract and unused is the zone of uselessness.

## 6. Policy, Level and Business Rules (ch. 19, 20)

- A system is a statement of policy, composed of smaller policies. Architecture groups policies that change for the same reasons and separates those that do not.
- **Level is the distance from inputs and outputs.** The farther a policy is from both, the higher its level. Source code dependencies point from lower-level to higher-level policy. Lower-level components are plugins to higher-level ones.
- **Critical Business Rules** would make or save the business money even if executed manually. **Critical Business Data** is the data they need.
- **Entity:** an object embodying a small set of critical business rules operating on critical business data. Pure business, with no knowledge of databases, user interfaces or frameworks. An entity can be an object with methods or a set of data structures and functions.
- **Use case:** an application-specific business rule. It describes input, output and the steps between them, and directs the entities. Entities know nothing of use cases. A use case does not describe the user interface and cannot tell whether delivery is web, console or service.
- **Request and response models:** a use case accepts simple request data structures and returns simple response data structures. They depend on nothing, do not derive from framework types such as `HttpRequest`, and are not entities, even where their fields coincide: they change for different reasons.

## 7. The Clean Architecture (ch. 22 and the 2012 article)

**The Dependency Rule.** Source code dependencies point only inward, toward higher-level policy. Nothing in an inner circle knows anything about an outer circle. The name of anything declared in an outer circle (function, class, variable, any named entity) is not mentioned by inner-circle code. Data formats declared in an outer circle, especially those generated by a framework, are not used by an inner circle.

**The circles**

- **Entities:** enterprise-wide critical business rules, or the business objects of a single application. Least likely to change when something external changes.
- **Use cases:** application-specific business rules. They orchestrate the flow of data to and from entities. Changes here do not affect entities; changes to the database, UI or frameworks do not affect this circle.
- **Interface adapters:** convert data between the form convenient for use cases and entities and the form convenient for an external agency. The whole MVC of a GUI lives here: presenters, views, controllers. So does all knowledge of the database: if it is SQL, all SQL is restricted to this circle.
- **Frameworks and drivers:** the database, the web framework and other tools. Little code beyond glue. This is where the details go.

The four circles are schematic. There may be more. The Dependency Rule always applies: moving inward, abstraction and policy level rise.

**Crossing boundaries.** Control typically flows controller → use case → presenter while every source dependency points inward. The contradiction is resolved with the Dependency Inversion Principle: the use case calls an interface declared in its own circle (output port) and the outer circle implements it. The same technique is used at every boundary.

**Data crossing boundaries.** Isolated, simple data structures: structs, data transfer objects, function arguments, hash maps. Entities and database rows are not passed across. Data always crosses in the form most convenient for the inner circle.

**Typical flow.** Controller packs input into a request model → input boundary (interface) → interactor (use case) → entities and data access interface (implemented by a gateway) → response model → output boundary (interface) → presenter builds a view model of strings and flags → view renders it.

## 8. Boundaries (ch. 16-18, 24, 25)

- **Independence.** A good architecture supports the use cases, the operation, the development and the deployment of the system. It decouples horizontally into layers and vertically into use cases, so that either can change without the other.
- **Decoupling modes.** Source level (modules in one executable), deployment level (jars, DLLs), service level (processes over the network). Keep the option to move between them; start with the cheapest and push decoupling only as far as the system needs.
- **Duplication.** True duplication changes together and should be removed. Accidental duplication looks alike but changes at different rates for different reasons, and must not be unified. Applies to similar use cases and to similar-looking records in different layers.
- **Drawing lines.** Draw boundaries between things that matter and things that do not. The GUI does not matter to the business rules. The database does not matter to the GUI or to the business rules. A boundary sits where there is an axis of change.
- **Premature decisions** are those unrelated to the business requirements: frameworks, databases, web servers, utility libraries, dependency injection. A good architecture makes them deferrable.
- **Plugin architecture.** UI and database are plugins to the business rules. Arrows cross each boundary in one direction, toward the core.
- **Boundary anatomy.** A boundary crossing at runtime is a function call passing data. The art is managing the source dependencies. Forms, from cheapest to most isolated: source-level within a monolith, deployment components, local processes, services. Threads are not boundaries. Higher-level processes must not know names or addresses of lower-level ones. Chattiness is limited as the boundary gets more expensive.
- **Partial boundaries.** A full boundary has reciprocal interfaces, input and output data structures, and independent deployment. When that is too expensive, hold the place:
  1. *Skip the last step:* do all the design work, deploy as one component.
  2. *One-dimensional boundary:* a strategy interface in one direction only.
  3. *Facade:* a class listing the services, with no dependency inversion.
  
  Each degrades easily if discipline lapses.
- **Layers and boundaries.** Boundaries exist everywhere. Implementing all of them is expensive; ignoring a needed one is expensive later. Over-engineering is often worse than under-engineering, and adding a boundary late is costly and risky. The architect guesses intelligently, watches for friction as the system evolves, and implements a boundary at the point where implementing costs less than ignoring. This is revisited continuously, not decided once.

## 9. Humble Objects (ch. 23)

Split behaviour at a boundary into a part that is hard to test and a part that is easy to test. The humble part is stripped to the bare minimum.

- **View and presenter.** The view is humble: it moves data to the screen. The presenter is testable: it formats dates, currency, flags and button states into a view model of plain strings and booleans.
- **Database gateway.** The use case declares a gateway interface with the operations it needs. The implementation in the database layer is humble and holds the SQL. The interactor is testable because the gateway can be replaced by a stub.
- **Data mappers.** Object-relational mappers load rows into data structures, not objects with behaviour. They belong in the database layer and form another humble-object boundary between gateway and database.
- **Service listeners.** Communication with other services follows the same pattern: the application loads simple data structures, the humble part formats them for the wire.

Humble objects appear at nearly every architectural boundary, and their presence greatly increases testability.

## 10. Main (ch. 26)

- Main is the ultimate detail and the lowest-level policy. Nothing depends on it except the operating system.
- It creates the factories, strategies and other global facilities, injects dependencies, loads configuration, then hands control to the high-level abstract parts.
- It is the dirtiest component and the place where dependency injection frameworks belong. Once dependencies are injected into Main, Main distributes them without the framework.
- Think of Main as a plugin. There can be one per configuration: development, test, production, per country, per customer.

## 11. Services (ch. 27)

- Services are not an architecture by themselves. Architecture is defined by boundaries that follow the Dependency Rule. A service that only separates behaviour is an expensive function call.
- **Decoupling fallacy.** Services sharing data on the wire or in a database remain coupled through it.
- **Independence fallacy.** Services coupled by data or behaviour cannot be developed and deployed independently.
- **Cross-cutting concerns.** A new feature that touches every service shows that functional decomposition alone does not protect against change.
- **Remedy.** Design each service internally with components that follow the Dependency Rule, so new features are added as new components. Architectural boundaries run through services, not between them.

## 12. Tests (ch. 28)

- Tests are part of the system and follow the Dependency Rule. They are the outermost circle: nothing depends on them, they depend inward.
- **Design for testability.** Tests strongly coupled to the system are fragile: one change breaks hundreds of tests and makes the system rigid. Do not depend on volatile things; in particular do not test business rules through the GUI.
- **Testing API.** Give tests an API that can verify all business rules and bypass security, expensive resources and the database. It decouples the structure of tests from the structure of the application, so both can evolve.
- A testing API with special powers is dangerous in production; keep it in a separately deployable component.

## 13. Details (ch. 29-32)

- **The database is a detail (ch. 30).** The data model is architecturally significant. The database is a mechanism for moving data between disk and memory. Rows and tables must not travel through the system; the architecture must not depend on the storage technology or even on whether there is one.
- **The web is a detail (ch. 31).** The GUI is a detail and the web is a GUI. It is an I/O device, and the business rules are kept independent of it. The industry has oscillated between centralising and distributing computing power; an architecture tied to one side pays at every swing.
- **Frameworks are details (ch. 32).** The relation is asymmetric: you commit to the framework, its author commits to nothing. Risks: the framework's own architecture is often not clean and asks you to derive business objects from its base classes; it helps early and fights you later; it may evolve in an unhelpful direction; a better one may appear. **Do not marry the framework.** Use it, keep it at arm's length behind an architectural boundary, do not let it into the inner circles. When it wants business objects derived from its classes, derive proxies in a plugin component instead. Dependency injection frameworks inject into Main; business objects carry no injection annotations. Some marriages are unavoidable (the standard library); make them knowingly.
- **Hardware is a detail (ch. 29).** Firmware is code coupled to hardware; it becomes obsolete as hardware evolves. Software can outlive hardware. Separate them with a hardware abstraction layer and an operating system abstraction layer whose interfaces express what the application needs, so the application is testable off-target.

## 14. Screaming Architecture (ch. 21)

- The top-level structure of a system should announce its use cases, as a building's blueprint announces "library" or "house". It should not announce a framework.
- Architectures are not supplied by frameworks. Frameworks are tools to be used, not architectures to conform to.
- A good architecture lets framework, database, web server and other environmental decisions be deferred and changed.
- The system is as ignorant as possible of how it is delivered. It can be delivered as a console app, a web app or a service without change to the fundamental architecture.
- All use cases can be unit-tested without the frameworks in place. Entities are plain objects with no dependency on frameworks or databases.

## 15. Organising the Code (ch. 33, 34)

- **Case study (ch. 33).** Partition the system along two dimensions: by actor (SRP) and by the Dependency Rule. That yields components per actor and per layer (views, presenters, interactors, controllers, utilities), which can then be deployed in any grouping.
- **Packaging styles (ch. 34).**
  - *Package by layer:* simplest start; does not scream, and does not prevent a controller from bypassing the business rules.
  - *Package by feature:* screams the domain; little protection inside the feature.
  - *Ports and adapters:* an inside (domain) and an outside (infrastructure); the outside depends on the inside.
  - *Package by component:* business rules and their persistence bundled behind one interface.
- **Organisation versus encapsulation.** If every type is public, packages are only folders and all four styles are the same thing. Use the language's visibility and module system so that a forbidden dependency does not compile. Where the compiler cannot help, enforce the direction with static analysis in the build.
- The best design intentions are destroyed quickly if the implementation strategy is not considered. Decide how the architecture maps to code structure and what enforces it.

## 16. Sources

- Uncle Bob, [The Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html), 13 August 2012
- Uncle Bob, [Screaming Architecture](https://blog.cleancoder.com/uncle-bob/2011/09/30/Screaming-Architecture.html), 30 September 2011
- Uncle Bob, *Clean Architecture: A Craftsman's Guide to Software Structure and Design*, Prentice Hall, 2017
- [Hexagonal Architecture](https://alistair.cockburn.us/hexagonal-architecture/)
- [The Onion Architecture](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/)
