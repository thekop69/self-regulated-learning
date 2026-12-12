/** The Workflow instance id of one part of a simulation run (part 1 keeps the run's own id). */
export const instanceId = (runId: string, part: number) => (part <= 1 ? runId : `${runId}-p${part}`);
