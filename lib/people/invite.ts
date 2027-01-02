import { actorProblem, findActive, logChange, type PeopleDocument, type PeopleResult } from "@/lib/people/people";
import { changePeople, peopleEditable, readPeople } from "@/lib/people/store";
import { issueInvite } from "@/lib/tech/invites";
import type { TechPerson } from "@/lib/tech/roster";

/** Issues a one-time sign-in link, replacing any unused one, and logs it. */
export async function sendInvite(request: Request, actor: TechPerson, personId: unknown) {
  const log = (doc: PeopleDocument): PeopleResult => {
    const denied = actorProblem(doc, actor);
    if (denied) return denied;
    const person = findActive(doc, personId);
    if (!person) {
      const off = doc.people.some((row) => row.id === personId);
      return { ok: false, status: 400, error: off ? "Turn this person's access on before sending an invite." : "That person is not on the staff list." };
    }
    return { ok: true, doc: logChange(doc, actor, `Created an invite link for ${person.name}`, Date.now()), value: person };
  };
  const logged = peopleEditable() ? await changePeople(log) : log(await readPeople());
  if (!logged.ok) return logged;
  const invite = await issueInvite(logged.value.id);
  const link = `${new URL(request.url).origin}/tech/invite?token=${encodeURIComponent(invite.token)}`;
  return { ...logged, link, expiresAt: invite.expiresAt };
}
