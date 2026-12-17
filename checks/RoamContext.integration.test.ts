// Staged beside T3's pinned, test-only provider replay harness by checks/replay.sh.
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { checkpointWorkspace } from "@t3tools/provider-testing/replayWorkspace";
import { materializeReplayTranscriptWorkspace } from "@t3tools/provider-testing/replayTranscript";
import {
  OrchestrationMessageContext,
  OrchestrationV2ThreadProjectionJson,
} from "@t3tools/contracts";
import { projectComposerContextForProvider } from "@t3tools/shared/composerContextReferences";
import { references, snapshot, readSnapshot } from "../../../../web/src/roam/references.ts";
import { CodexOrchestratorReplayHarness } from "../Adapters/CodexAdapterV2.testkit.ts";
import { ClaudeOrchestratorReplayHarness } from "../Adapters/ClaudeAdapterV2.testkit.ts";
import { provideDeterministicTestRuntime } from "./DeterministicRuntime.ts";
import { materializeReplayTranscriptRuntimeInstructions } from "./ReplayRuntimeInstructions.ts";
import { materializeFixtureInput } from "./fixtures/shared.ts";
import { findReplayFixture, readReplayFixtureTranscript } from "./ProviderReplayFixtures.ts";
import {
  enabledInstanceSettings,
  runOrchestratorV2ProviderReplayScenario,
} from "./ProviderReplayHarness.ts";

for (const name of ["simple", "queued_turn", "message_steering"]) {
  for (const provider of ["codex", "claudeAgent"]) {
    it.effect(provider + " delivers one Roam snapshot for two references / " + name, () =>
      Effect.gen(function* () {
        const fixture = findReplayFixture(name)!;
        const driver = fixture.providers.find((d) => d.driver === provider)!;
        const harness =
          provider === "codex" ? CodexOrchestratorReplayHarness : ClaudeOrchestratorReplayHarness;
        const workspace = yield* checkpointWorkspace(name);
        const material = yield* materializeFixtureInput({
          scenario: name,
          fixtureInput: fixture.buildInput(),
          driver: driver.driver,
          modelSelection: driver.modelSelection,
        }).pipe(Effect.provide(IdAllocator.layer), provideDeterministicTestRuntime);
        const command = material.commands.findLast((c) => c.type === "message.dispatch")!;
        const original = command.text;
        const fact = "violet-pelican-735";
        const draft = "Read ((TEST-0001)) and ((TEST-0001))";
        const { text, records } = snapshot(
          draft,
          references(draft).map((ref) => ({ ...ref, graph: "Demo" })),
          [
            {
              graph: "Demo",
              kind: "block",
              uid: "TEST-0001",
              title: "Venue notes",
              text: fact,
            },
          ],
        );
        const context = Schema.decodeUnknownSync(OrchestrationMessageContext)({
          version: 1,
          records,
        });
        assert.equal(records.length, 1);
        const projected = projectComposerContextForProvider({ text, records: context.records });
        assert.equal(projected.split(fact).length, 2);
        assert.equal(projected.split("ref=" + records[0]!.contextId).length, 3);
        assert.isFalse(text.includes(fact));
        // Both the dispatch step and the command list share the same command object.
        Object.assign(command, { text, context });
        const raw = yield* readReplayFixtureTranscript(driver.transcriptFile);
        const expected = process.env.ROAM_NEGATIVE_CONTROL
          ? projected.replace(fact, "incorrect")
          : projected;
        const replay = JSON.parse(JSON.stringify(raw, (_k, v) => (v === original ? expected : v)));
        assert.ok(
          replay.entries.some(
            (e: { type: string }) =>
              e.type === "expect_outbound" &&
              JSON.stringify(e).includes(expected.includes(fact) ? fact : "incorrect"),
          ),
        );
        const transcript = materializeReplayTranscriptRuntimeInstructions(replay, {
          driver: driver.driver,
          model: driver.modelSelection.model,
        });
        const decoded = yield* harness.decodeTranscript(
          provider === "codex"
            ? materializeReplayTranscriptWorkspace(transcript, workspace)
            : transcript,
        );
        const result = yield* runOrchestratorV2ProviderReplayScenario(
          {
            name: name + "/" + provider,
            transcript: decoded,
            commands: material.commands,
            steps: material.steps,
            projectionThreadIds: material.projectionThreadIds,
            runtimePolicyOverride: { ...driver.runtimePolicyOverride, cwd: workspace },
          },
          harness,
          { settings: enabledInstanceSettings(driver) },
        ).pipe(provideDeterministicTestRuntime);
        const projection = [...result.projections.values()][0]!;
        const restored = Schema.decodeUnknownSync(OrchestrationV2ThreadProjectionJson)(
          JSON.parse(JSON.stringify(projection)),
        );
        const message = restored.messages.find((m) => m.id === command.messageId)!;
        assert.equal(message.text, text);
        assert.deepEqual(message.context, context);
        assert.equal(readSnapshot(message.context?.records[0])?.text, fact);
        const item = restored.turnItems.find(
          (item) => item.type === "user_message" && item.messageId === command.messageId,
        );
        assert.ok(item?.type === "user_message" && item.runId);
        assert.deepEqual(item.context, context);
        const visible = restored.visibleTurnItems.map((row) => row.item);
        assert.ok(visible.some((i) => i.type === "assistant_message" && i.runId === item.runId));
        assert.ok(
          visible.some(
            (i) =>
              i.type === "user_message" &&
              i.runId === item.runId &&
              i.context?.records.some((r) => readSnapshot(r)?.text === fact),
          ),
        );
        assert.equal(projection.runs.at(-1)?.status, "completed");
      }).pipe(Effect.provide(NodeCrypto.layerSecureRandom), Effect.scoped),
    );
  }
}
