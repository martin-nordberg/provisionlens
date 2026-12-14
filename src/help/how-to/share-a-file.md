# Share a file between two computers

Two people can use one household file from their own computers, through a folder that OneDrive keeps the same on both. One computer edits at a time; the other shows the file read-only and follows the changes. Google Drive for desktop, Syncthing or a shared Windows folder work the same way.

**Set it up once**

1. Put the `.plens` file in a OneDrive folder. On **each** computer, right-click the folder in File Explorer and choose **Always keep on this device**, so the file is there even offline.
2. Update ProvisionLens on both computers to the same version (an older version only warns that the file is open elsewhere).
3. On each computer, open the file from that folder (the same password on both), then in **Setup › File settings › Sharing with another computer**:
   - give the computer a name the other will show, such as _Pat's laptop_;
   - choose how long without use before it hands the file over (15 minutes unless you change it);
   - choose **Allow the folder…** and pick the OneDrive folder, so either computer can ask the other to hand the file over, and so the app can spot conflict copies.

**Day to day**

- The first computer to open the file edits it. The other shows a banner: _Read-only: Chris's laptop is editing, active 3 minutes ago_, and follows the changes, checking every 20 seconds.
- When the editing computer has gone unused for the set time, it saves and hands the file over. The other takes it as soon as someone uses it there, after a short wait in case both try at once.
- **Ask to edit** on the banner asks the editing computer to hand it over. If no one has used that computer for two minutes, it does so at once; otherwise it asks there, and hands over if no one answers within two minutes.
- **Take over now** is for when the other computer is off or asleep with the file open. A laptop that stops (asleep, off, offline) for ten minutes is shown as stopped, and the other takes the file as soon as someone uses it.
- When a laptop wakes, it waits for OneDrive to catch up (up to a minute) before it saves. You can keep working; the status bar says _Saving…_ meanwhile.
- If the other computer did take the file while yours was away, yours doesn't save over it when it wakes: it becomes read-only with the other's version, keeps your latest changes in this browser's backups, and offers **Save my changes as a copy…**. Enter those changes again in the shared file by hand.

**Conflict copies**

If both computers edit while offline, OneDrive keeps both versions and names one after the computer, such as _Household-DESKTOP-4FJ2K.plens_. ProvisionLens warns when it sees one in the folder. It doesn't merge them: **Open read-only** to see what's in it, enter what's missing in the shared file, then **Move to the backup folder**.

See also [File settings](help:page-setup-file) and [Back up and restore](help:backup).
