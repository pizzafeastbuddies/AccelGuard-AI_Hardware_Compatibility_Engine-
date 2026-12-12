# Compatibility rules

The planned Python engine will use deterministic, built-in rules. Each finding
should identify the rule, the input evidence it used, the affected dependency
or target, and a concise explanation. Rules should be repeatable for identical
inputs and should preserve uncertainty rather than inventing missing hardware
or package facts.

The rule framework and evaluator are not implemented in this foundation. No
compatibility verdicts, recommendations, or risk scores are currently produced
by the Python package. The existing TypeScript application has its own
prototype rules; they are not yet shared with or delegated to Python.

Future rule groups may cover declared framework/runtime combinations, version
constraints, target-specific package declarations, and portability signals.
These are areas for later implementation, not supported checks today. Python
rules are planned as the eventual source of analysis truth, with other
interfaces calling the same library rather than reimplementing rule logic.
