import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ generate: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({requireApiAuth: () => null}));
vi.mock("@/lib/llm", () => ({createLlmClient: () => ({generateText: mocks.generate})}));
vi.mock("@/lib/llm/settings", () => ({loadLlmSettingsRecord: () => ({config:{model:"test"}})}));
vi.mock("@/lib/facts/repository", () => ({listFacts: () => []}));
vi.mock("@/lib/rfps/repository", () => ({getRfpById: () => ({title:"Bid",requirements:[]})}));
vi.mock("@/lib/drafting/repository", () => ({
  listProposalSections: () => [{id:"a",bodyMarkdown:"Other text"},{id:"b",title:"Scope",bodyMarkdown:"Selected text"}],
  updateProposalSection: mocks.update,
}));

function send(sectionId: string, mode="ask") {
  return POST(new NextRequest("http://localhost", {method:"POST",body:JSON.stringify({sectionId,mode,prompt:"What is included?"})}),{params: Promise.resolve({id:"rfp"})});
}
describe("section assistant", () => {
  it("answers about the selected section without writing", async () => {
    mocks.generate.mockResolvedValue("Answer");
    expect((await send("b")).status).toBe(200);
    expect(mocks.generate.mock.calls[0]![0].messages[1].content).toContain("Selected text");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("never silently edits a different section", async () => {
    mocks.generate.mockClear();
    expect((await send("stale","change")).status).toBe(404);
    expect(mocks.generate).not.toHaveBeenCalled();
  });
});
