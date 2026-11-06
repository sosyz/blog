---
title: "双语对照与术语注解的写法"
description: "翻译文章时，译文下面跟着原文，生僻的词点一下就能看注解。这篇是格式示例。"
type: 踩坑
topic: Web
tags: [Markdown, 翻译, 写作]
pubDate: "2026-11-05"
---

翻译文章时，我希望读者随时能对照原文，碰到生僻术语也能马上看到解释。下面几段是我自己写的示例：每段译文后面跟着它的英文原文，右上角的「对照原文」可以把原文收起来；带虚线的词，鼠标移上去、用键盘聚焦或者点一下，都能看到注解。

## 一段示例

> [!en] A sample section

读翻译过来的技术文章，最怕的是[翻译腔]{translationese | 照搬原文语序和句式、读起来不像中文的译文}。逐字对应的句子看着忠实，读的人却得在脑子里再翻译一遍。

> [!en]
> The hardest part of reading a translated technical article is translationese. A sentence that maps word for word looks faithful, but the reader has to translate it again in their head.

好的译文先弄懂作者想说什么，再按中文的习惯说出来。原文放在旁边不是为了挑错，而是让读者拿不准的时候有地方可查。

> [!en]
> A good translation first works out what the author means, then says it the way Chinese would. The original sits alongside not to catch mistakes, but to give readers somewhere to check when they are unsure.

术语也一样。第一次出现时给出[原词]{source term | 术语在原文里的写法，方便读者搜索}，之后保持统一，读者就不会在三个译名之间迷路。所有注解过的词会自动汇总到文末的术语对照表。

> [!en]
> The same goes for terms. Give the source term the first time it appears and keep it the same afterwards, so readers don't get lost among three different renderings.

## 写法

原文写成以 `[!en]` 开头的引用块，紧跟在它对应的译文后面；标题的原文可以直接写在 `[!en]` 同一行。术语写成 `[译名]{English | 一句解释}`，只写解释时省掉竖线。

```md title="示例.md"
## 一段示例

> [!en] A sample section

读翻译过来的技术文章，最怕的是[翻译腔]{translationese | 照搬原文语序的译文}。

> [!en]
> The hardest part of reading a translated technical article is translationese.
```

几点约定：

- 原文块只放原文，不加评论。想吐槽用页边便利贴（`> [!aside]`）。
- 注解要短，一两句话；它显示在一张小纸条上，宽度不到 300px。
- 术语可以整个加粗（`[**译名**]{…}`），但不要套链接或代码；注解里只写纯文字。
- 划线评论只落在译文上，原文、注解和术语表都不参与。
