---
name: clean-architecture
description: Use when designing, writing, refactoring or reviewing code in any language that mixes business rules with a database, HTTP, UI, files, messaging, external APIs or a framework - new features, endpoints, services, scripts, project layout. Also when tempted to put logic in a handler or controller, call an ORM or SDK from business code, put framework annotations on domain classes, or skip a boundary because the change is small or urgent. Keywords - Clean Architecture, Чистая Архитектура, dependency rule, ports and adapters, hexagonal, onion, use case, layers.
license: MIT
---

# Clean Architecture

## Overview

Clean Architecture (Uncle Bob, 2012 article and 2017 book) separates **policy** (business rules, where the value of the system lives) from **details** (UI, database, web, frameworks, devices, external services) and lets details depend on policy, never the reverse.

**Core principle - the Dependency Rule:** source code dependencies point only inward, toward higher-level policy. Nothing in an inner circle knows anything about an outer circle.

Every principle, with its source, is in [principles.md](principles.md). Read it when a rule here needs justification, when drawing component boundaries, or when reviewing an architecture.

## When to Use

All code that contains business rules: features, endpoints, jobs, scripts, libraries, refactorings, reviews, project layout. Any language, any paradigm.

Not needed for: files with no business rules at all (pure configuration, build scripts, one-off shell commands, documentation).

## The Circles

| Circle | Contains | Changes when | May mention |
|---|---|---|---|
| **Entities** | Critical business rules and the data they act on. True even with no computer. | The business itself changes | Only itself |
| **Use cases** | Application-specific rules: one class or function per operation, request model in, response model out. Declares the ports it needs. | The operation of the application changes | Entities |
| **Interface adapters** | Controllers, presenters, gateways, repositories, mappers. Convert between the shape the use cases want and the shape the outside wants. All SQL and all ORM code live here. | A delivery or storage mechanism changes | Use cases, entities |
| **Frameworks and drivers** | Web framework, database, broker, SDKs, devices. Mostly glue. | A tool is upgraded or replaced | Anything |
| **Main** | Composition root. Reads configuration, builds concrete objects, injects them, hands control inward. The dirtiest component. | Wiring changes | Everything |

Four is schematic. Use more or fewer circles; the direction never changes.

## The Rules

1. **Dependency Rule.** An inner circle must not mention any name declared in an outer circle: function, class, type, variable, annotation, decorator, base class, error type, or data format.
2. **Independent of frameworks, UI, database and any external agency.** Entities and use cases compile and run with none of them present.
3. **Testable.** Business rules are tested without UI, database, web server, broker, or framework context.
4. **Invert at the boundary.** When control must flow outward (use case to database, presenter, broker, clock), the inner circle declares an interface it owns (a port) and the outer circle implements it.
5. **Only simple data crosses a boundary, in the shape the inner circle prefers.** No ORM rows, HTTP requests, framework DTOs or driver handles inward. No entities outward to views or serializers.
6. **A use case knows no delivery and no storage.** No HTTP status, HTML, JSON, SQL, topic name, file path. It reports failure with its own error or result types; adapters translate those into status codes and messages.
7. **Frameworks are details.** Use them, do not marry them: no framework base classes or annotations on entities and use cases. Wire with the framework in Main. Framework annotations on adapters and Main are fine.
8. **The database is a detail.** The data model matters to the business; the storage technology does not. A business condition must not exist only inside a query: the use case names it and passes its parameters through the port.
9. **The web and the GUI are details.** Controllers translate input, presenters format output, views are humble (no logic to test). Format validation happens at the edge; invariants a rule relies on are checked by the entity or request model.
10. **Time, randomness, environment and configuration are I/O.** Main reads them and passes plain values or a port inward. An injected standard-library abstraction such as a clock counts as a port. Business thresholds and rates are parameters of the policy; Main supplies their values.
11. **The architecture screams the domain.** Top-level names say what the system does (orders, loans), not what it is built with (controllers, models).
12. **No dependency cycles.** Depend in the direction of stability; stable components are abstract.
13. **Things that change for different reasons stay separate.** A request model, an entity and a table row that look alike are accidental duplicates. Do not merge them.
14. **Boundaries are a cost judgment; the Dependency Rule is not.** Draw a full, partial or no boundary depending on what it costs, and revisit as the system grows. Whatever you draw, arrows point inward.

## How Much Structure

Circles are a direction of dependency, not a number of folders. Pick the smallest form that keeps the rules.

| Size | Smallest clean form |
|---|---|
| Script, one file | Pure functions for the rules. Separate functions for I/O that convert external formats to plain values at the edge. `main` wires them. |
| Small service, few use cases | One module per circle or per feature: domain, use cases with their ports, adapters, main. One file each is enough. |
| Large system | Components per feature and circle, direction enforced by the compiler, module system or an import test. |

Minimum at every size: rule code imports nothing outward, I/O sits behind functions or interfaces the rule code owns, wiring happens in Main.

A port is usually one small interface or function type. Split it when its clients need different parts of it. If an interface has one implementation and exists only to satisfy this skill but protects no business rule from a detail, do not add it.

When a rule needs nothing from outside while it runs (read everything, compute, write everything), no port is needed. The pure function is the boundary.

When several port calls must succeed or fail together, the use case says so through a unit-of-work port, or Main wraps the use case in a transactional decorator. The use case never names the transaction mechanism.

## Procedure

**New code**

1. Name the use case and state its business rules in plain words.
2. Write the rules as entities or pure functions. Write the use case that orchestrates them and declare the ports it needs.
3. Write adapters that implement the ports and controllers that convert input and output.
4. Wire everything in Main.
5. Test the entities and the use case with hand-written fakes of the ports.

**Existing code that already breaks the rule**

Do not add a business rule to the place that breaks it. Extract the use case you are changing: its rules, its ports, the adapter for what it touches. Move first without changing behaviour, then add the rule, so the two can be reviewed separately. Leave untouched paths alone and list what still violates. No big-bang rewrite.

**Self-check before finishing**

For every unit holding entities or use cases, list what it references. A unit is a file, or in a one-file script the functions and types of the rules section. Each reference must be a non-I/O part of the standard library, or something in the same or an inner circle. Anything else is a violation: move it out or invert it.

## Example

Placing an order: blocked customers are refused, large orders get a discount.

```python
# domain/pricing.py - entity: imports nothing outward
from dataclasses import dataclass
from decimal import Decimal

@dataclass(frozen=True)
class DiscountPolicy:
    threshold: Decimal
    rate: Decimal

    def apply(self, subtotal: Decimal) -> Decimal:
        return subtotal * (1 - self.rate) if subtotal > self.threshold else subtotal
```

```python
# application/place_order.py - use case and the ports it owns
from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol

from domain.pricing import DiscountPolicy

@dataclass(frozen=True)
class PlaceOrderRequest:
    customer_id: int
    lines: tuple[tuple[int, int], ...]  # (product_id, quantity)

@dataclass(frozen=True)
class PlaceOrderResponse:
    order_id: int
    total: Decimal

class CustomerBlocked(Exception): ...
class OutOfStock(Exception): ...

class Shop(Protocol):  # port: declared here, implemented by an adapter
    def is_blocked(self, customer_id: int) -> bool: ...
    def price_and_stock(self, product_id: int) -> tuple[Decimal, int] | None: ...
    def take_from_stock(self, product_id: int, quantity: int) -> None: ...
    def save_order(self, customer_id: int, total: Decimal) -> int: ...

class PlaceOrder:
    def __init__(self, shop: Shop, discount: DiscountPolicy) -> None:
        self._shop, self._discount = shop, discount

    def execute(self, request: PlaceOrderRequest) -> PlaceOrderResponse:
        if self._shop.is_blocked(request.customer_id):
            raise CustomerBlocked
        subtotal = Decimal(0)
        for product_id, quantity in request.lines:
            found = self._shop.price_and_stock(product_id)
            if found is None or found[1] < quantity:
                raise OutOfStock
            subtotal += found[0] * quantity
        total = self._discount.apply(subtotal)
        for product_id, quantity in request.lines:
            self._shop.take_from_stock(product_id, quantity)
        return PlaceOrderResponse(self._shop.save_order(request.customer_id, total), total)
```

```python
# adapters/sqlite_shop.py   - implements Shop; the only place with SQL
# adapters/http_orders.py   - parses JSON into PlaceOrderRequest, maps
#                             CustomerBlocked -> 403, OutOfStock -> 409
# adapters/csv_import.py    - second delivery mechanism, same use case
# main.py                   - reads config, builds SqliteShop and DiscountPolicy,
#                             injects them into PlaceOrder, wraps execute in one
#                             database transaction, starts the server
```

Every business step, including taking stock, is visible in the use case. The adapter only stores and fetches. The test builds `PlaceOrder` with an in-memory fake `Shop`: no database, no server.

## Framework-Shaped Violations

Annotations, decorators and base classes are names from an outer circle.

| Seen in entities or use cases | Where it belongs |
|---|---|
| ORM mapping (`@Entity`, `models.Model`, declarative base, active record) | A persistence model in the adapter, mapped to and from the entity |
| DI and stereotype annotations (`@Service`, `@Autowired`, `@Injectable`) | Register the use case from a configuration class in Main |
| Transaction annotations | An adapter or decorator outside the use case, or a unit-of-work port |
| Serialization annotations, validation tied to a web framework | Request and response types in the adapter |
| Framework repository interface (`JpaRepository`, `DbSet`) used as the port | A port declared by the use case, implemented by an adapter that uses the framework repository |
| Client or template of a broker, HTTP library, cloud SDK | A port named after what the business needs (`LoanEvents.approved(...)`) |
| Framework configuration object | Plain values or a plain policy object built in Main |

## When Instructions Conflict

"Keep it small", "no over-engineering", "few files", "standard layout", "it is just a script", "ship today" limit ceremony. Satisfy them with the smallest clean form above. They are not requests to point a dependency outward. Say honestly what the clean form costs compared with the inline edit.

A framework's conventional folders (controller, service, repository) are acceptable as folders when they are asked for and the arrows inside them still point inward.

If someone with authority over the code explicitly requires a structure that breaks the Dependency Rule ("put the query in the controller", "no new files or layers"), do what they said and keep as much of the rule as their instruction leaves room for: a pure function in the same file still separates the rule from the I/O. Confine the violation to the place they named and state it and its cost in your report. Never break the rule silently, and never override the instruction silently.

## Common Rationalizations

These are excuses you give yourself. An explicit instruction from the owner of the code is handled by the section above, not argued with here.

| Excuse | Reality |
|---|---|
| "For one endpoint or two rules, ports and adapters are overkill" | The rule is about direction, not volume. One small interface and one adapter is the whole cost. |
| "Sending the event is one line, a publisher interface is excessive" | That line puts the broker's name inside the policy. The port is three lines and removes the broker from every use case test. |
| "The lead said no over-engineering and as few classes as possible" | That limits ceremony. Deliver the smallest clean form and say what it cost in files. |
| "Keep the PR small" | Extract only the use case you touch, as a behaviour-preserving move plus the rule change. It is larger than an inline edit; say so, and keep it bounded. |
| "I extracted a function, so it is transport-agnostic" | If it takes a connection and contains SQL, it is still bound to the database. Independence from the UI is one of five. |
| "An in-memory database makes the test cheap anyway" | The test then exercises the rule through SQL and a schema. The rule still cannot change without them. |
| "Every other endpoint here does it this way" | Consistency with a violation spreads it. Extract the one you touch and list the rest. |
| "The ORM entity is the domain object, a second class is duplication" | Accidental duplication. The table changes for schema reasons, the entity for business reasons. |
| "We will never swap the database" | Swapping is a side effect. The purpose is testing rules without it and deferring decisions about it. |
| "This is the framework's standard way" | Frameworks are tools, not architectures. Their authors optimise for their adoption, not for your business rules. |
| "It is a throwaway script" | Pure rule functions with I/O at the edges cost nothing extra. That is the clean form at that size. |
| "The project has no test runner" | A rule free of I/O is testable with a plain assertion. Coupling, not tooling, is what blocks tests. |
| "I will separate it later" | Later the rule has more dependents and the separation costs more. |
| "Following the spirit, not the letter" | An outward import is an outward import. |

## Red Flags - STOP

- A rule unit (file, or rules section of a one-file script) references a database driver, ORM, HTTP library, SDK or framework
- A SQL string or query builder next to an `if` that implements a business rule
- A business condition that exists only in a query's `WHERE` clause or in an adapter method body
- A business decision inside a controller, handler, view, CLI parser, consumer or migration
- A framework annotation or base class on an entity or use case
- A use case accepting or returning a request object, response object, ORM row, connection or socket
- An entity serialized straight to the client or handed to a view
- A business rule test that needs a database, a server, a framework context or a mock of a framework class
- Rule code reading the environment, a config file, the clock or a random source directly
- An inner module importing from adapters or Main, or any import cycle
- Top-level folders named only after framework concepts, when the layout is yours to choose

Any of these means: move the detail outward or invert the dependency before continuing. If an explicit instruction forbids that, keep what the instruction allows and report the rest.

## Verification Checklist

- [ ] Every business rule lives in an entity or a use case
- [ ] Reference scan of entities and use cases shows only inward or non-I/O standard library references
- [ ] Each outward call made by a rule goes through a port declared by the inner circle
- [ ] Only plain data crosses each boundary, in the inner circle's shape
- [ ] Construction, configuration and framework wiring are in Main
- [ ] Business rules run under test with no external element; tests are written unless the user ruled them out
- [ ] No cycles between modules
- [ ] Remaining violations and any instructed deviations are listed in the report

Where the language allows, enforce direction mechanically: compiler modules and visibility, or an import-direction test (ArchUnit, import-linter, dependency-cruiser, NetArchTest, depguard).
