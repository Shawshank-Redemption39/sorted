// A new screen opens at the top. Without this the browser keeps the old scroll position, so after
// scrolling down a long list the next screen started halfway down. Going back keeps where you were.
import { useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

export function ScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useLayoutEffect(() => {
    if (type !== "POP") window.scrollTo(0, 0);
  }, [pathname, type]);
  return null;
}
