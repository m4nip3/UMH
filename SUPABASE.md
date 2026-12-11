# Thiết lập tài khoản email cho UMH

## Bước S1

1. Trong Supabase Dashboard, mở **Authentication → Providers → Email**. Bật đăng ký email và xác nhận email.
2. Trong **Authentication → URL Configuration**, đặt **Site URL** thành `https://m4nip3.github.io/UMH/` và thêm chính URL đó vào **Redirect URLs**. Nếu thử trên máy với `http://localhost:8489/`, thêm cả địa chỉ này. Mở đúng URL đã thêm, kể cả đường dẫn và dấu gạch chéo cuối.
3. Đặt Project URL và khóa bắt đầu bằng `sb_publishable_` trong `supabase-config.js`. Giữ khóa quản trị trong Dashboard.
4. Mở `#tai-khoan` trên bản chạy qua HTTPS hoặc localhost. Chọn **Đăng ký email**, dùng dữ liệu thử và mở link xác nhận trên cùng trình duyệt. Sau đó đăng xuất và thử đăng nhập lại.
5. Thử nhập sai mật khẩu, đổi sang chế độ khách và tắt mạng. Nhật ký khách và tài khoản trên máy vẫn có thể sử dụng khi trang đã được mở.

S1 dùng Supabase Auth. Thao tác đăng ký, đăng nhập gửi email và thông tin xác thực dẫn xuất từ mật khẩu. Nhật ký và tài khoản trên máy tiếp tục dùng bộ lưu trữ cũ. Phần tạo bảng lưu bản mã sẽ đi cùng bước đồng bộ.

Phiên email lưu trong bộ nhớ của tab. Trình duyệt chỉ lưu mã kiểm chứng PKCE để mở liên kết xác nhận trong một tab khác của cùng trình duyệt. Mở lại trang cần đăng nhập lại.

Nếu thư xác nhận không tới tài khoản thử, kiểm tra cấu hình SMTP và giới hạn người nhận email của dự án.

## Bước S2

Tài khoản trên máy tạo mới dùng định dạng v2. Khi đăng nhập thành công vào tài khoản v1, UMH tạo và mở thử bản v2, đối chiếu nội dung, lưu tạm bản mã v1 rồi thay thế dữ liệu. Nếu trình duyệt từ chối ghi, tài khoản v1 vẫn hoạt động và UMH sẽ thử chuyển đổi vào lần đăng nhập sau.

1. Đăng nhập bằng tên tài khoản trên thiết bị đang giữ nhật ký, rồi mở **Tài khoản → Mã khôi phục**.
2. Nhập mật khẩu hiện tại, tạo mã, cất mã và chọn **Kích hoạt mã**. Mã mới chỉ thay thế mã cũ sau khi lưu thành công.
3. Để kiểm tra khôi phục trên tài khoản thử, đăng xuất, mở **Quên mật khẩu tài khoản trên máy?**, rồi dùng tên tài khoản và mã để đặt mật khẩu mới. Đăng nhập lại và kiểm tra lịch sử hai trang.

UMH dùng khóa dữ liệu AES-GCM riêng cho mỗi tài khoản. Mật khẩu và mã khôi phục mở hai bản bọc của cùng một khóa dữ liệu. Supabase Auth vẫn là phiên xác thực email riêng ở bước này. Mã khôi phục S2 cần bản dữ liệu mã hóa trên thiết bị.

## Bước S3

1. Trên dự án Supabase thử nghiệm, mở **SQL Editor** và chạy toàn bộ `supabase-s3.sql` một lần. Tệp này tạo bảng mới và RPC, nên nếu dự án đã có bảng `umh_vaults` từ thiết kế cũ, hãy dùng dự án thử riêng để giữ nguyên dữ liệu hiện có.
2. Điền Project URL và Publishable Key theo bước S1. Đăng ký và xác nhận email. Đăng nhập tài khoản trên máy, đăng nhập tài khoản email, rồi mở **Đồng bộ đám mây**. Chọn đồng ý và mở kho bằng mật khẩu kho.
3. Mở một trình duyệt khác với cùng địa chỉ web. Tạo hoặc mở tài khoản trên máy, đăng nhập bằng cùng email và nhập cùng mật khẩu kho. Viết một bài mẫu ở từng thiết bị để kiểm tra.
4. Thử mất mạng, cùng sửa một bài và kết nối lại. Mở **Lịch sử và biểu đồ** để xem các bản xung đột. Có thể sửa hoặc xóa từng bản.
5. Thử **Xóa dữ liệu đám mây** rồi bật lại thiết bị còn lại. Lượt đồng bộ cũ phải dừng. Kho muốn dùng lại cần được người dùng chủ động xác nhận.
6. Kiểm tra RLS bằng hai tài khoản thử có UUID khác nhau. Dùng quyền `authenticated` với phiên của tài khoản B để đọc UUID của A, kết quả phải rỗng. RPC chỉ thay đổi hàng của người gọi. Kiểm tra lần nữa với khóa publishable và không có phiên để xác nhận khách không được đọc hay gọi RPC.

Kho đồng bộ có mật khẩu riêng, được mở lại mỗi phiên. Nếu mất mật khẩu kho, các bản nhật ký còn trên máy vẫn dùng được và có thể tạo một kho mới. Hồ sơ và tùy chọn trên máy tiếp tục được lưu tại máy.

Xóa kho đặt bản mã thành rỗng và đổi mã thế hệ ở máy chủ. Thiết bị từng kết nối dùng mã thế hệ cũ không thể tự tái tạo kho. Dấu của bài đã xóa được giữ trong bản mã để thiết bị ngoại tuyến lâu ngày không tự phục hồi bài đó.

## Đăng nhập UMH một lần

- Mở **Tài khoản UMH**, đăng ký bằng email và xác nhận trên cùng trình duyệt. Sau đó đăng nhập bằng email và mật khẩu UMH. Các lần đăng nhập sau sẽ tự mở nhật ký và đồng bộ trong cùng phiên.
- Trên thiết bị khác, đăng nhập bằng cùng email và mật khẩu. Nội dung nhật ký đã đồng bộ sẽ hiện trong **Lịch sử và biểu đồ**.
- Khi mở kho S3 cũ có mật khẩu riêng, nhập mật khẩu kho cũ cùng mật khẩu UMH một lần để cập nhật bản bọc khóa. Bản mã nhật ký vẫn giữ nguyên.
- Trong **Đồng bộ đám mây → Chép nhật ký từ tài khoản trên máy**, nhập tên và mật khẩu tài khoản cũ. Bản gốc vẫn nằm trên trình duyệt đang giữ nó. Nếu nguồn là bản localhost thì mở bản UMH mới ngay trên địa chỉ localhost đã dùng trước đây.
- Nếu trang đã mở mà mạng bị ngắt, người dùng từng đăng nhập trên trình duyệt đó có thể mở bản lưu tại máy. Đăng nhập lại khi có mạng để tiếp tục đồng bộ.
