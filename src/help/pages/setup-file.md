# File settings

The file’s password and recovery key, encryption, and backups: rolling backups in this browser and, at most daily, a copy to a folder you choose. See [Back up and restore](help:backup).

**Plan history** keeps earlier versions of the plan inside the file: about one for each 15 minutes of editing, the last 30. **Restore…** puts the plan back as it was then, without changing the ledger; the plan as it was before the restore is kept too, so a restore can be undone the same way.

**Sharing with another computer** is for a file in a synced folder, such as OneDrive, used from two computers. One computer edits at a time, and the file records which one: its [[lease]], refreshed every two minutes. Set this computer's name (the other computer shows it), how long without keyboard or mouse use before this computer hands the file over, and whether it takes the file as soon as you use it once the other computer has handed it over or stopped. These settings are this computer's, not the file's.

Opening the file while the other computer is editing it opens it **read-only**: a banner says who is editing and when they were last active, and the page follows their changes, checking the file every 20 seconds.

After the time set in **Hand the file over after** with no keyboard or mouse use, the editing computer saves and hands the file over; the other computer takes it as soon as someone uses it there (after a short wait, in case both try at once). On the read-only computer, **Ask to edit** asks the editor to hand it over: if no one has used that computer for two minutes it hands over at once, otherwise it asks, and hands over if no one answers. Both computers need **Allow the folder…** (here or on the banner) for asking to work. **Take over now** is for when the other computer is off or asleep with the file open.

Before every save, the editing computer checks that the file is still its own to write. If the other computer took it over (say while this one was asleep) or changed it, this one doesn't save over it: it becomes read-only with the other computer's version, keeps its own latest changes in this browser's backups, and offers **Save my changes as a copy…**.

With the folder allowed, the app also warns of **conflict copies** a sync service made when both computers edited at once. See [Share a file between two computers](help:share-a-file).
