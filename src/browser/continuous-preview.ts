/**
 * 连续预览增量渲染辅助工具：
 * 基于顶级子节点序列化签名比较公共前缀长度，并通过离屏舞台完成未命中前缀后缀节点的资源加载与测量。
 */

/** 计算两个签名序列的公共前缀长度，用于连续渲染复用未变更 DOM 节点 */
export function findCommonPrefixLength(
  previous: readonly string[],
  next: readonly string[]
): number {
  const maximum = Math.min(previous.length, next.length);
  let index = 0;
  while (index < maximum && previous[index] === next[index]) {
    index += 1;
  }
  return index;
}

/** 为 DOM 节点生成稳定的结构签名 */
export function createNodeSignature(node: Node): string {
  if (node instanceof Element) {
    return `element:${node.outerHTML}`;
  }
  return `node:${node.nodeType}:${node.textContent ?? ""}`;
}

/** 在挂载容器内创建离屏连续预览渲染舞台，用于在不闪烁页面的前提下测量与完成图表渲染 */
export function mountContinuousRenderStage(
  root: HTMLElement,
  articleTemplate: HTMLElement,
  content: DocumentFragment
) {
  const article = articleTemplate.cloneNode(false) as HTMLElement;
  article.dataset.continuousRenderStage = "true";
  article.append(content);
  root.append(article);

  return {
    article,
    takeContent() {
      const rendered = article.ownerDocument.createDocumentFragment();
      rendered.append(...Array.from(article.childNodes));
      return rendered;
    },
    dispose() {
      article.remove();
    }
  };
}
