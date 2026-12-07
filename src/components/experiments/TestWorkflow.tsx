/** One test's stage as a route. The reading itself lives in `testStage`. */

import { WorkflowPreview } from "@/components/platform/WorkflowPreview";
import { testWorkflowSteps, type TestStageInput } from "./testStage";

export function TestWorkflow(props: TestStageInput & { className?: string }) {
  const { className, ...input } = props;
  return <WorkflowPreview label="Test stage" steps={testWorkflowSteps(input)} className={className} />;
}
