import { describe, it, expect, beforeEach } from "vitest";
import {
  getParameterChangeMetrics,
  parameterChangesByName,
  resetCounters,
} from "./events.js";

describe("getParameterChangeMetrics", () => {
  beforeEach(() => {
    resetCounters();
  });

  it("produces valid Prometheus output with no events", () => {
    const output = getParameterChangeMetrics();
    expect(output).toBe(
      [
        "# HELP aura_vault_parameter_changes_total Total number of parameter_changed events indexed.",
        "# TYPE aura_vault_parameter_changes_total counter",
        "aura_vault_parameter_changes_total 0",
        "",
      ].join("\n"),
    );
  });

  it("emits one HELP/TYPE pair for a single parameter name", () => {
    parameterChangesByName["perf_fee_bps"] = 2;

    const output = getParameterChangeMetrics();
    const helpMatches = output.match(/# HELP aura_vault_parameter_changes_by_name_total/g) ?? [];
    const typeMatches = output.match(/# TYPE aura_vault_parameter_changes_by_name_total/g) ?? [];

    expect(helpMatches).toHaveLength(1);
    expect(typeMatches).toHaveLength(1);
    expect(output).toContain('aura_vault_parameter_changes_by_name_total{param="perf_fee_bps"} 2');
  });

  it("emits one HELP/TYPE pair for multiple parameter names and escapes label values", () => {
    parameterChangesByName["perf_fee_bps"] = 1;
    parameterChangesByName['quoted"name\\with\nnewline'] = 3;

    const output = getParameterChangeMetrics();
    const helpMatches = output.match(/# HELP aura_vault_parameter_changes_by_name_total/g) ?? [];
    const typeMatches = output.match(/# TYPE aura_vault_parameter_changes_by_name_total/g) ?? [];

    expect(helpMatches).toHaveLength(1);
    expect(typeMatches).toHaveLength(1);
    expect(output).toContain('aura_vault_parameter_changes_by_name_total{param="perf_fee_bps"} 1');
    expect(output).toContain(
      'aura_vault_parameter_changes_by_name_total{param="quoted\\"name\\\\with\\nnewline"} 3',
    );
  });
});
