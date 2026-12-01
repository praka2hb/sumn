export function Portrait(props: { src: string | null; size: number }) {
  if (!props.src) return null;
  return <img class="portrait" src={props.src} width={props.size} height={props.size} alt="" decoding="async" />;
}
