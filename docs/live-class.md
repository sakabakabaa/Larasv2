# Live class manual check

Run this with a student account in a live session and a second tab available.

1. Check in during the join window. Confirm the session opens, then open the same session in another tab and confirm the editing warning appears after either tab changes an answer.
2. Turn the browser network off. Type into a short answer. Confirm the answer remains visible and the quiet "Belum tersimpan" message appears.
3. While offline, enter more than 20,000 characters. Confirm the editor keeps the text, shows the length message, and does not send it. Shorten it below the limit.
4. Turn the network on. Confirm the draft saves without another click. Reload the page and verify the saved answer is still shown.
5. Repeat the offline edit, then sign out or let the session expire before reconnecting. Sign in again and return to the session. Confirm the local draft is restored and sent once.
6. Leave a second tab open with an older revision. Save in the first tab, then try to save in the second. Confirm the conflict shows both versions and lets the student choose one.
7. Try checking in after `joinUntil`. Confirm the server rejects the request with the closed message. A student already checked in can continue until the session end.
8. Leave a required activity blank and submit. Confirm submission is rejected with the specific incomplete message. Complete it and submit again.
