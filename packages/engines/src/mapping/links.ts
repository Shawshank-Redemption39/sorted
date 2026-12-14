// Cook-home links and family members move through fixed steps only,
// so there is never a half-joined state.

import type { LinkStatus, MemberStatus } from "../../../shared/src/index.ts";

const LINK_MOVES: Record<LinkStatus, LinkStatus[]> = {
  invited: ["waiting", "removed"],
  waiting: ["active", "removed"],
  active: ["paused", "removed"],
  paused: ["active", "removed"],
  removed: [], // a removed cook joins again with a new request, which makes a new approval
};

export function canMoveLink(from: LinkStatus, to: LinkStatus): boolean {
  return LINK_MOVES[from].includes(to);
}

const MEMBER_MOVES: Record<MemberStatus, MemberStatus[]> = {
  waiting: ["active", "removed"],
  active: ["removed"],
  removed: ["waiting"], // asking to join again
};

export function canMoveMember(from: MemberStatus, to: MemberStatus): boolean {
  return MEMBER_MOVES[from].includes(to);
}

/** Can this link see the kitchen right now? Only an active link can. */
export function linkSeesKitchen(status: LinkStatus): boolean {
  return status === "active";
}
