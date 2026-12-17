# search-alias-repair

本波只修三处已经打开的赋值。

- 作品搜索 `tenonrailSearchWorksRecorded` 现在只 `y.zongmc LIKE`。库里 `yp.aka`、`yp.aka2` 存另外两个名字。观世音菩萨普门品的两个又名在这两列。
- 搜索页时长、随便听听、分类的点击写在 `content-app.js`，函数写在 `searchPage.js` 的 `attach` 里，没有交回。
- 网页点随机，`finishOpen` 里两次 `openFullPlayer`。第二次会拆掉 `is-expanded` 再装上，展开动画走两遍。App 原生接管不加 `is-expanded`。

空文案：别名是空的，只按主标题找。这一下没有进搜索。页已经打开，不再做第二次展开。

未开刀时套件只锁这三句目标赋值。开刀后套件再锁文件里的真赋值。
