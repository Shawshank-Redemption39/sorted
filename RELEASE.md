# Before a change goes live

Merging to `main` publishes the app. The machine checks a lot; it can't tell whether something looks good. So, every time:

1. **The checks are green.** "test" and both "screens" jobs, on the pull request itself.
2. **Every screen you changed has a picture taken.** If its walk-through in `tests/e2e/` doesn't open it, add a `shot()`. Cover it empty, with one thing, with many, and with long names.
3. **Look at the pictures yourself.** They are in `build/e2e-shots/` after `tests/e2e/all.sh`, and in `screens-webkit` on the pull request's run. Look at each changed screen and the ones around it: does anything overlap, look empty, get cut off, or take space for nothing? Would you be happy to show it?
4. **Walk the whole journey once** when setup, Meals, Groceries or Zepto changed: set up a home, pick and approve food, build the cart, see the bill, pay, and come back.
5. **Coming back from Zepto, from every place that leads there:** connecting from the prompt on Meals, from Groceries and from the cart; paying, and leaving without paying. Each ends on a page that says what happened and what to do next.
6. **After it is live, open the live app** and check the change is there. A phone that already has Sorted keeps the old version until it has fetched the new one, so don't call a note fixed for the owner until their phone shows it.
7. **Say what wasn't checked.** A real iPhone and a real Zepto order can't be tested here: name what the owner should try.
