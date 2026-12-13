export default function Placeholder({ title, stage }: { title: string; stage?: string }) {
  return (
    <>
      <div className="head"><h2>{title}</h2></div>
      <div className="card empty">
        <p>Раздел готовится{stage ? `, ${stage}` : ''}.</p>
        <p className="mut">Вход, меню и доступы уже работают. Данные WB и Ozon появятся после подключения ключей.</p>
      </div>
    </>
  );
}
