// 読む人の立場・頼み方・手順を切り替える。この script が動かない時は、全部の内容が順に表示される。
(() => {
  const panels = [...document.querySelectorAll(".panel")];
  const links = [...document.querySelectorAll(".readers a")];
  const ways = [...document.querySelectorAll(".way")];
  const wayButtons = [...document.querySelectorAll(".ways button")];

  const showPanel = (id) => {
    for (const panel of panels) panel.classList.toggle("on", panel.id === id);
    for (const link of links) {
      if (link.hash === `#${id}`) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
  };

  const showWay = (id) => {
    for (const way of ways) way.hidden = way.id !== id;
    for (const button of wayButtons) button.setAttribute("aria-pressed", String(button.dataset.way === id));
  };

  // 壊れた % 列の # は decodeURIComponent が例外を投げるので、指す場所が無いものとして扱う
  const hashTarget = () => {
    try {
      return document.getElementById(decodeURIComponent(location.hash.slice(1)));
    } catch {
      return null;
    }
  };

  // URL の # が指す場所を含む立場と頼み方を開く。指す場所が無ければ、はじめて使う人の内容を開く
  const openHash = () => {
    const target = hashTarget();
    const panel = target?.closest(".panel");
    showPanel(panel ? panel.id : "use");
    const way = target?.closest(".way");
    if (way) showWay(way.id);
    return panel ? target : null;
  };

  const setUpSteps = (list, listIndex) => {
    const steps = [...list.children].map((item, index) => {
      const heading = item.querySelector("h4");
      const detail = item.querySelector(".detail");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = heading.textContent;
      detail.id = `step-${listIndex}-${index}`;
      button.setAttribute("aria-controls", detail.id);
      heading.replaceChildren(button);
      return { button, detail };
    });
    const select = (selected) => {
      steps.forEach(({ button, detail }, index) => {
        button.setAttribute("aria-expanded", String(index === selected));
        detail.hidden = index !== selected;
      });
    };
    const addMove = (detail, to, label, className) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.textContent = label;
      button.addEventListener("click", () => {
        select(to);
        const { button: title, detail: shown } = steps[to];
        (shown.querySelector(`.${className}`) ?? shown.querySelector(".move button")).focus({ preventScroll: true });
        title.scrollIntoView({ block: "nearest" });
      });
      detail.querySelector(".move").append(button);
    };
    steps.forEach(({ button, detail }, index) => {
      button.addEventListener("click", () => select(index));
      const move = document.createElement("div");
      move.className = "move";
      detail.append(move);
      if (index > 0) addMove(detail, index - 1, "前の手順", "prev");
      if (index < steps.length - 1) addMove(detail, index + 1, "次の手順", "next");
    });
    select(0);
  };

  document.querySelectorAll(".steps").forEach(setUpSteps);
  document.querySelector(".ways").hidden = false;
  for (const button of wayButtons) button.addEventListener("click", () => showWay(button.dataset.way));
  showWay("flow");

  // 立場を切り替えても画面の位置を動かさず、選んだ立場を URL に残す
  for (const link of links) {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      if (location.hash !== link.hash) {
        savePosition();
        history.pushState({ y: scrollY }, "", link.hash);
      }
      openHash();
    });
  }
  // 立場を切り替えた後の「戻る」では、ブラウザが立場の先頭へ移動してしまう。閲覧位置を履歴に残し、そこへ戻す
  const savePosition = () => history.replaceState({ y: scrollY }, "");
  const openAndScroll = () => {
    const target = openHash();
    const y = history.state?.y;
    if (y === undefined) target?.scrollIntoView();
    else scrollTo(0, y);
    savePosition();
  };
  let saveTimer;
  addEventListener("scroll", () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(savePosition, 150);
  });
  addEventListener("popstate", openHash);
  addEventListener("hashchange", openAndScroll);

  document.documentElement.classList.add("js");
  openAndScroll();
})();
