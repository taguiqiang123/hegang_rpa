<template>
  <h1 class="wordmark" aria-label="东北开放世界：鹤岗篇">
    <span class="series">东北开放世界</span>
    <span class="title" aria-hidden="true">鹤岗<span class="stamp">篇</span></span>
    <span class="latin" aria-hidden="true">HEGANG</span>
    <!-- 用透明度遮罩模拟旧印刷的缺墨，字形仍由本地中文字体绘制。 -->
    <svg width="0" height="0" aria-hidden="true">
      <filter id="ink" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency=".36" numOctaves="3" seed="12" />
        <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  5 5 5 0 -4.5" />
        <feComposite in="SourceGraphic" operator="in" />
      </filter>
    </svg>
  </h1>
</template>

<style scoped>
/* 整组字标按字号等比缩放，印章相对“岗”字定位。 */
.wordmark {
  color: var(--paper);
  margin: 0 0 0 .04em;
  width: max-content;
  font-size: clamp(90px, min(10.8vw, 18vh), 216px);
  line-height: 1;
  transform: rotate(-4deg) skewX(-7deg);
  transform-origin: left center;
  text-shadow: 1px .03em .01em rgb(0 0 0 / 52%);
}
.series, .latin {
  display: flex;
  align-items: center;
  width: 100%;
  color: var(--amber);
  font-weight: 900;
}
.series { font-size: .16em; letter-spacing: .28em; gap: .55em; margin: 0 0 .68em .12em; }
.series::before {
  content: '';
  width: 1.35em;
  height: .81em;
  background: repeating-linear-gradient(to right, currentColor 0 .26em, transparent .26em .48em);
  transform: skewX(-20deg);
}
.series::after, .latin::before, .latin::after {
  content: '';
  height: 2px;
  flex: 1;
  background: currentColor;
}
.title {
  display: block;
  position: relative;
  font-weight: 400;
  font-family: 'Microsoft YaHei', 'PingFang SC', sans-serif;
  -webkit-text-stroke: .03em;
  letter-spacing: .028em;
  line-height: 1.04;
  filter: url(#ink);
}
.stamp {
  position: absolute;
  left: 102%;
  top: 3%;
  color: var(--paper);
  background: #cb3921;
  border: .06em solid var(--paper);
  box-shadow: 0 0 0 .085em #cb3921;
  font-size: .21em;
  padding: .1em .06em .13em .1em;
  border-radius: .1em;
  transform: rotate(9deg);
  font-weight: 700;
  text-shadow: none;
  -webkit-text-stroke: 0;
}
.latin {
  font: 800 .132em/.95 var(--digits);
  letter-spacing: .48em;
  margin: .67em 0 0;
}
.latin::before { margin-right: .77em; }
.latin::after { margin-left: .29em; }
</style>
