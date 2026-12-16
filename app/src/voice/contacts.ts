/**
 * Demo phone contacts and on-device matching (PRD §10, REC-02/05).
 *
 * Matching happens on the device: the contact list is never sent to the AI.
 * The AI only passes on the name it heard ("Ama"); we look it up locally.
 */

export type Contact = { id: string; name: string; phone: string };

export const DEMO_CONTACTS: readonly Contact[] = [
  { id: "c1", name: "Ama Mensah", phone: "055 880 0487" },
  { id: "c2", name: "Ama Boateng", phone: "020 123 4567" },
  { id: "c3", name: "Kofi Asante", phone: "024 111 2233" },
  { id: "c4", name: "Akosua Owusu", phone: "026 555 4433" },
  // Saved under one name, registered to another: shows the name-mismatch warning (REC-08).
  { id: "c5", name: "Yaw Darko", phone: "024 999 8877" },
];

/** Contacts whose first or last name starts with the spoken name (case-insensitive). */
export function matchContacts(spoken: string, contacts: readonly Contact[] = DEMO_CONTACTS): Contact[] {
  const wanted = spoken.trim().toLowerCase();
  if (wanted === "") return [];
  return contacts.filter((contact) => {
    const full = contact.name.toLowerCase();
    return full === wanted || full.split(/\s+/).some((part) => part.startsWith(wanted));
  });
}
