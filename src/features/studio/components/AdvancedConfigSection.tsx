import { Settings2 } from "lucide-react";
import type {
  ModelParameterDefinition,
  ParameterValue,
} from "../../../types/imageGeneration.ts";
import { LoraListField } from "./LoraListField.tsx";
import { ParameterField } from "./ParameterField.tsx";

interface AdvancedConfigSectionProps {
  primaryParameters: ModelParameterDefinition[];
  additionalParameters: ModelParameterDefinition[];
  parameterValues: Record<string, ParameterValue>;
  onParameterChange: (key: string, value: ParameterValue) => void;
}

export function AdvancedConfigSection({
  primaryParameters,
  additionalParameters,
  parameterValues,
  onParameterChange,
}: AdvancedConfigSectionProps) {
  const renderParameter = (parameter: ModelParameterDefinition) => {
    if (parameter.key === "loras") {
      return (
        <LoraListField
          key={parameter.key}
          definition={parameter}
          value={parameterValues[parameter.key]}
          onChange={(value) => onParameterChange(parameter.key, value)}
        />
      );
    }

    return (
      <ParameterField
        key={parameter.key}
        definition={parameter}
        value={parameterValues[parameter.key]}
        onChange={(value) => onParameterChange(parameter.key, value)}
      />
    );
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="flex h-6 w-6 items-center justify-center rounded bg-orange-500/10">
          <Settings2 className="h-3.5 w-3.5 text-orange-400" />
        </div>
        <h2 className="text-[13px] font-bold uppercase tracking-widest text-neutral-300">
          Advanced Config
        </h2>
      </div>

      <div className="space-y-3">{primaryParameters.map(renderParameter)}</div>

      {additionalParameters.length > 0 && (
        <details className="group rounded-xl border border-white/5 bg-white/1">
          <summary className="cursor-pointer select-none px-4 py-3 text-xs font-semibold uppercase tracking-wider text-neutral-400 transition-colors hover:text-neutral-200">
            Additional Options
          </summary>
          <div className="space-y-3 p-4 pt-0">
            {additionalParameters.map(renderParameter)}
          </div>
        </details>
      )}
    </section>
  );
}
