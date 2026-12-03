# 实测铁律与失败图例（按需读取）

> 每条都是真实花钱买来的教训。组装提示词前扫一遍；新教训按同格式追加。

## 编辑类

| # | 教训 | 根因 | 正确做法 |
| --- | --- | --- | --- |
| E1 | 编辑必须走 `/edit` 端点 | fal 把各族编辑拆成独立端点，老统一端点**静默忽略 image_urls**→凭空文生图出陌生人（nb2、gpt-image-2 均踩过） | registry 的 `ops.edit` 已按通道声明 `inputs.images.field` 自动路由；新增模型先取 schema 确认端点结构 |
| E2 | 编辑请求体保持最小 | 多余参数（aspect_ratio/num_images 等）疑似触发整幅重绘 | 只发 `prompt + image_urls`（+ openai 质量档） |
| E3 | 验证"原地编辑"要量化 | 目测不可靠 | ffmpeg SSIM 输入 vs 输出：>0.9 原地 / 0.7-0.8 中度重绘 / ~0.5 整幅重绘（分通道基准见 models.json 的 edit_ssim_verified）|
| E4 | 画幅判断必须看 EXIF 方向 | iPhone 竖拍物理存储是横幅+rotation 标记，ffprobe 的 w/h 不含方向→把竖片当横片 | 脚本 readImageSize 已解析 orientation 5-8；先怀疑工具链再怀疑模型 |
| E5 | 编辑可能漂移身份 | 生成式编辑的本性 | 不变量块逐条复述+每轮人审；写实精修用 SSIM 0.95+ 的模型 |

## 提示词类

| # | 教训 | 根因 | 正确做法 |
| --- | --- | --- | --- |
| P1 | 否定式措辞诱导反效果 | "禁止分屏对比图"→产出左右拼图 | 只写正向："输出单张完整照片" |
| P2 | 软化动词执行力度不足 | "简化/清理背景"被执行成轻虚化，杂物全留 | 硬动词逐项点名："删除/全部移除"+ 删除必配补全方案 |
| P3 | 笼统词等于没写 | "淡化面部小瑕疵"→法令纹痘痘全没动 | 面部瑕疵固定枚举逐项点名：法令纹/痘痘/痘印/黑眼圈/泛红/碎发/油光 |
| P4 | 族名有强先验 | 提示词写"彝族/苗族"可能诱发服装重绘 | 只做外观描述（"银质项链""刺绣纹样"），不写族名 |
| P5 | 只写"纯白背景"→简笔画化 | 模型把指令理解为风格切换 | 细节（腮红/胡须/材质）显式写进主体块 |

## 模型特性类

| # | 教训 | 正确做法 |
| --- | --- | --- |
| M1 | grok 实际返回 JPEG（魔数与扩展名不符） | 脚本已按魔数纠正；下游处理别按 PNG 假设 |
| M2 | gpt-image-2 不支持 transparent background（422） | 透明底走白底生成+cutout 抠图（全模型通用） |
| M3 | （历史，模型已下架）旧版 nano-banana 编辑=整幅重绘 | 迭代模型行为会变化——换代后必须重跑 SSIM 基准 |
| M4 | 大面积场景替换会让 SSIM 对原图失真（0.4x） | SSIM 低≠事故；按区域人工复核是否"只改了该改的" |

## 双通道类（fal vs Replicate）

| # | 教训 | 正确做法 |
| --- | --- | --- |
| C1 | 同一模型在不同平台的托管形态不同：fal 的 nb21/edit 是对话式编辑端点（原地改，SSIM 0.975）；Replicate 的 nb21 是单文件模型，编辑=整幅重绘倾向（SSIM 0.174，场景/光线全换），参数（match_input_image）只能保画幅保不了场景 | 写实精修类编辑认准 fal /edit 通道；Replicate 通道适合文生图和"重新构想"类编辑；跨通道对比时 SSIM 是唯一客观裁判（2026-10-09 A/B 实测） |
| C2 | Replicate 是异步预测 API（create→poll→fetch），与 fal 队列 API 不同 | providers/replicate.mjs 已实现 `Prefer: wait=60` + 轮询 + 退避 + resume；token 用环境变量或 providers/token.txt |
| C3 | Replicate 输出文件 1 小时后被清理（`data_removed`） | CLI 生成后立即下载并重试 3 次；别把 URL 存起来过夜 |
| C4 | 同一语义在两通道字段名不同（`image_urls` vs `image_input`/`input_images`/`image`） | 以 `models.json` 的 `inputs` 映射为准，别硬编码字段名 |
