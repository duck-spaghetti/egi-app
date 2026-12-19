# Applying technical standards

Before designing, implementing or reviewing code, read the human
[contributor conventions](../contributing.md). Consult the owning component's
contracts and configured tooling instead of importing another component's toolchain.

Apply documentation conventions to touched code; record unrelated legacy gaps as
separate work. Check acceptance and relevant failure cases at the appropriate seam.
A mock or syntax check does not establish native database behavior. Report checks
that could not run and their effect on confidence. Distinguish tool proposals,
configuration and executed verification.
