/**
 * The comparison table on each app page (components/site/AppPage.astro): the app next to the tools people pick for that
 * job (Notes vs Notion…), not the big suites (those live in config/compare.ts for /vs). Facts come from the vendors' own
 * pages on `checked` (links in `sources`); re-check before editing. Keep our gaps in the table, as in compare.ts.
 */
import { OURS, info, no, partial, yes, type Cell } from "./compare";

export interface AppComparison {
  checked: string;
  competitors: string[];
  /** `cells[0]` is Work Inbox, then one per competitor. */
  rows: { label: string; cells: Cell[] }[];
  sources: string[];
}

export const APP_COMPARE: Record<string, AppComparison> = {
  "shared-notes": {
    checked: "2026-11-27",
    competitors: ["Notion", "Confluence", "Google Docs"],
    rows: [
      { label: "Edited together, live", cells: [yes("Named cursors and selections"), yes("Live co-editing"), yes("Live co-editing"), yes("The most polished live co-editing")] },
      {
        label: "Mail, chat and calendar in the same place",
        cells: [yes("Mail, chat, calendar, drive and contacts, one sign-in"), partial("Notion Mail and Calendar as separate apps, no team chat"), no("A wiki; mail and chat are other products"), yes("Gmail, Chat and Calendar in Google Workspace")],
      },
      { label: "Databases and wikis", cells: [no("Notes and folders; lists live in Collections"), yes("Databases, wikis and public pages"), yes("Spaces, page trees and templates"), no("Documents only")] },
      { label: "Open source, on your own servers", cells: [yes("AGPL, runs on your own Cloudflare account"), no("Closed source, cloud only"), no("Closed source"), no("Closed source, hosted by Google")] },
      {
        label: "Price per person",
        cells: [OURS.price, info("Free for one; Plus $10, Business $20 a member a month (annual)"), info("Free up to 10 users, then Standard from about $5 a user a month"), info("Free for individuals; for a team, Workspace at $7 to $22 a month (annual)")],
      },
    ],
    sources: ["https://www.notion.com/pricing", "https://www.atlassian.com/software/confluence/pricing", "https://workspace.google.com/pricing"],
  },
  "team-chat": {
    checked: "2026-11-27",
    competitors: ["Slack", "Microsoft Teams", "Google Chat"],
    rows: [
      { label: "Channels, DMs and threads", cells: [yes("Public and private channels, DMs, threads"), yes("Channels, DMs, threads"), yes("Channels, chats and replies"), yes("Spaces, DMs and threads")] },
      { label: "Message history", cells: [yes("All of it, on every plan"), partial("90 days on the free plan, all on paid plans"), yes("Kept on paid plans"), yes("Kept, per your Workspace settings")] },
      { label: "Voice and video calls", cells: [no("Not yet"), yes("Huddles"), yes("Meetings and calls"), yes("Google Meet")] },
      { label: "Guests from outside", cells: [no("Not yet"), yes("Guests and Slack Connect on paid plans"), yes("Guest access"), yes("External people in spaces, if the admin allows")] },
      { label: "Mail, notes and calendar in the same place", cells: [yes("One workspace, one sign-in"), no("Chat only"), yes("Part of Microsoft 365 with Outlook"), yes("Part of Google Workspace with Gmail")] },
      { label: "Open source, on your own servers", cells: [yes("AGPL, runs on your own Cloudflare account"), no("Closed source"), no("Closed source"), no("Closed source")] },
      { label: "Price per person", cells: [OURS.price, info("Free with limits; Pro $8.75, Business+ $18 a user a month (monthly)"), info("Teams Essentials $4 a user a month (annual); with Microsoft 365, $7 to $22"), info("With Google Workspace, $7 to $22 a month (annual)")] },
    ],
    sources: ["https://slack.com/pricing", "https://www.microsoft.com/en-us/microsoft-teams/compare-microsoft-teams-business-options", "https://workspace.google.com/pricing"],
  },
  "team-calendar": {
    checked: "2026-11-27",
    competitors: ["Google Calendar", "Outlook", "Calendly"],
    rows: [
      { label: "Team calendars side by side", cells: [yes("Colleagues overlaid, private events as busy"), yes("Overlay colleagues' calendars"), yes("Calendars side by side"), no("A booking tool, not a calendar")] },
      { label: "Invitations to people outside", cells: [yes("From your own mailbox; answers update the event"), yes("Invitations and RSVPs"), yes("Invitations and RSVPs"), yes("They book from your link")] },
      { label: "Booking pages", cells: [no("Not yet"), partial("Appointment schedules on paid plans"), partial("Microsoft Bookings in business plans"), yes("Its core: booking links, routing, round robin")] },
      { label: "Phone apps and CalDAV", cells: [no("No CalDAV: the web app, and an .ics feed"), yes("Apps, CalDAV"), yes("Outlook apps everywhere"), info("Syncs with Google, Outlook and iCloud")] },
      { label: "Price per person", cells: [OURS.price, info("With Google Workspace, $7 to $22 a month (annual)"), info("With Microsoft 365, $7 to $22 a month (annual)"), info("Free for one; Standard $10, Teams $16 a seat a month (annual)")] },
    ],
    sources: ["https://workspace.google.com/pricing", "https://www.microsoft.com/en-us/microsoft-365/business/compare-all-microsoft-365-business-products", "https://calendly.com/pricing"],
  },
  "shared-drive": {
    checked: "2026-11-27",
    competitors: ["Google Drive", "Dropbox", "OneDrive"],
    rows: [
      { label: "Shared with people or the team", cells: [yes("Per person or the whole team, folders included"), yes("Shared drives and sharing"), yes("Team folders and sharing"), yes("Sharing and SharePoint sites")] },
      { label: "Links with a password and an expiry", cells: [yes("Password, expiry, or a frozen copy"), partial("Expiry for people; no link passwords"), yes("On paid plans"), yes("On business plans")] },
      { label: "Older versions of a file", cells: [no("Not yet: a new upload replaces the file"), yes("Version history"), yes("Version history"), yes("Version history")] },
      { label: "Desktop sync app", cells: [no("Not yet: the browser and ZIP downloads"), yes("Drive for desktop"), yes("Desktop app"), yes("Built into Windows")] },
      { label: "Edit documents in the browser", cells: [no("Stores and previews; edit in your own apps"), yes("Docs, Sheets and Slides"), partial("Through Microsoft and Google apps"), yes("Word, Excel and PowerPoint for the web")] },
      { label: "Open source, on your own servers", cells: [yes("Your own R2 on your Cloudflare account"), no("Closed source"), no("Closed source"), no("Closed source")] },
      { label: "Price per person", cells: [OURS.price, info("With Google Workspace, $7 to $22 a month (annual)"), info("Standard about $18 a user a month (annual), at least 3 users"), info("With Microsoft 365, $7 to $22 a month (annual)")]},
    ],
    sources: ["https://workspace.google.com/pricing", "https://www.dropbox.com/plans", "https://www.microsoft.com/en-us/microsoft-365/business/compare-all-microsoft-365-business-products"],
  },
  "shared-contacts": {
    checked: "2026-11-27",
    competitors: ["Google Contacts", "Outlook People", "HubSpot CRM"],
    rows: [
      { label: "One address book for the team", cells: [yes("Everyone reads and edits it"), partial("Personal; colleagues come from the directory"), partial("Personal; shared through Exchange"), yes("Shared records for the team")] },
      { label: "Filled from the mail you send", cells: [yes("Automatically, no duplicates"), partial("\"Other contacts\" from people you e-mail"), partial("Suggestions from your mail"), partial("With the e-mail integration")] },
      { label: "Conversations on the contact", cells: [yes("Latest threads from your mailboxes"), no("Not shown"), partial("Recent mail in the contact card"), yes("Activity timeline with logged e-mail")] },
      { label: "Phone sync", cells: [no("No CardDAV yet; vCard export"), yes("Android, iOS and CardDAV"), yes("Outlook apps"), partial("Mobile app")] },
      { label: "Price per person", cells: [OURS.price, info("With Google Workspace, $7 to $22 a month (annual)"), info("With Microsoft 365, $7 to $22 a month (annual)"), info("Free for 2 users and 1,000 contacts; Starter from about $15 a seat a month")] },
    ],
    sources: ["https://workspace.google.com/pricing", "https://www.microsoft.com/en-us/microsoft-365/business/compare-all-microsoft-365-business-products", "https://www.hubspot.com/pricing/crm"],
  },
  "custom-apps": {
    checked: "2026-11-27",
    competitors: ["Airtable", "Linear", "Notion"],
    rows: [
      { label: "Your own fields and views", cells: [yes("Eleven field types; list, table, board, timeline, calendar"), yes("Many field types, views and interfaces"), partial("Issues with set fields, labels and custom views"), yes("Database properties and views")] },
      { label: "Formulas", cells: [no("Not yet"), yes("Formulas, rollups and lookups"), no("None"), yes("Formulas and rollups")] },
      { label: "IDs, cycles and triage", cells: [yes("TAS-12 IDs, cycles, triage, SLAs"), no("Not built in"), yes("What it's built for"), partial("IDs and sprints in its project databases")] },
      { label: "GitHub", cells: [yes("PRs and commits link and move records by ID"), partial("Through integrations"), yes("Deep GitHub and GitLab sync"), partial("Link previews and synced databases")] },
      { label: "Mail, chat and calendar in the same place", cells: [yes("One workspace, one sign-in"), no("A database only"), no("Issue tracking only"), partial("Notion Mail and Calendar as separate apps")] },
      { label: "Price per person", cells: [OURS.price, info("Free with limits; Team $20 a seat a month (annual)"), info("Free with limits; Basic $10, Business $16 a user a month (annual)"), info("Plus $10, Business $20 a member a month (annual)")] },
    ],
    sources: ["https://airtable.com/pricing", "https://linear.app/pricing", "https://www.notion.com/pricing"],
  },
};
