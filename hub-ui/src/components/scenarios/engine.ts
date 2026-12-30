// The rules of a scenario, exactly as the hub has them: this is the hub's own code, not a copy. What the hub played when the scenario was
// saved is what the person sees. The only file of the dashboard that reaches into the server's folder — import the engine from here.
export * from '../../../../src/scenarios/engine';
// by name as well: Node, where the tests run, does not see through the `export *` inside the engine's own index
export { HUB_TABS } from '../../../../src/scenarios/engine/types';
